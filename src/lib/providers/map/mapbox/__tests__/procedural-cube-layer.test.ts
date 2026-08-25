import { beforeEach, describe, expect, it, vi } from 'vitest';

const { coordinate, rendererInstances, geometry, material } = vi.hoisted(() => {
  const geometry = { dispose: vi.fn() };
  const material = { dispose: vi.fn() };
  const rendererInstances: Array<{
    resetState: ReturnType<typeof vi.fn>;
    render: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    autoClear: boolean;
  }> = [];
  const coordinate = {
    x: 0.58,
    y: 0.41,
    z: 0.00001,
    meterInMercatorCoordinateUnits: vi.fn(() => 0.000001),
  };
  return { coordinate, rendererInstances, geometry, material };
});

vi.mock('mapbox-gl/dist/mapbox-gl-csp', () => ({
  default: {
    MercatorCoordinate: {
      fromLngLat: vi.fn(() => coordinate),
    },
  },
}));

vi.mock('three', () => {
  class FakeMatrix4 {
    makeTranslation = vi.fn(() => this);
    makeRotationX = vi.fn(() => this);
    makeRotationY = vi.fn(() => this);
    makeRotationZ = vi.fn(() => this);
    scale = vi.fn(() => this);
    multiply = vi.fn(() => this);
    fromArray = vi.fn(() => this);
  }
  class FakeVector3 {
    constructor(..._values: number[]) {}
  }
  class FakeScene {
    add = vi.fn();
    clear = vi.fn();
  }
  class FakeGroup {
    add = vi.fn();
  }
  class FakeCamera {
    projectionMatrix = new FakeMatrix4();
  }
  class FakeRenderer {
    autoClear = true;
    resetState = vi.fn();
    render = vi.fn();
    dispose = vi.fn();

    constructor() {
      rendererInstances.push(this);
    }
  }
  const FakeBoxGeometry = vi.fn(function () {
    return geometry;
  });
  const FakeMaterial = vi.fn(function () {
    return material;
  });
  const FakeMesh = vi.fn(function () {
    return {};
  });
  return {
    BoxGeometry: FakeBoxGeometry,
    MeshBasicMaterial: FakeMaterial,
    Mesh: FakeMesh,
    Scene: FakeScene,
    Group: FakeGroup,
    Camera: FakeCamera,
    Matrix4: FakeMatrix4,
    Vector3: FakeVector3,
    WebGLRenderer: FakeRenderer,
  };
});

import {
  createProceduralCubeLayer,
  isProceduralTestCubePlacement,
} from '@/lib/providers/map/mapbox/procedural-cube-layer';

const options = {
  id: 'model-3d-test-cube',
  position: { lat: 40.42930078757143, lng: 29.720230088519322 },
  rotation: { x: 0, y: Math.PI / 4, z: 0 },
  scale: 2,
  altitudeOffset: 3,
};

beforeEach(() => {
  vi.clearAllMocks();
  rendererInstances.length = 0;
});

describe('procedural cube layer', () => {
  it('validates category and WGS84 placement before layer creation', () => {
    expect(isProceduralTestCubePlacement({ ...options, category: 'test' })).toBe(true);
    expect(isProceduralTestCubePlacement({ ...options, category: 'uploaded' })).toBe(false);
    expect(
      isProceduralTestCubePlacement({
        ...options,
        category: 'test',
        position: { lat: 91, lng: options.position.lng },
      }),
    ).toBe(false);
  });

  it('applies coordinate/mercator transform and disposes every GPU resource', () => {
    const handle = createProceduralCubeLayer(options);
    const map = { getCanvas: () => ({}) } as never;
    const gl = {} as WebGL2RenderingContext;

    handle.layer.onAdd!(map, gl);
    const renderer = rendererInstances[0]!;
    expect(renderer.autoClear).toBe(false);

    handle.layer.render!(gl, new Array(16).fill(1));
    expect(renderer.resetState).toHaveBeenCalledTimes(1);
    expect(renderer.render).toHaveBeenCalledTimes(1);

    handle.layer.onRemove!(map, gl);
    handle.dispose();
    expect(geometry.dispose).toHaveBeenCalledTimes(1);
    expect(material.dispose).toHaveBeenCalledTimes(1);
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });
});
