'use client';

import mapboxgl from 'mapbox-gl/dist/mapbox-gl-csp';
import * as THREE from 'three';
import type { LatLng } from '@/lib/providers/types';

/**
 * Mapbox'ta gösterilebilen tek 3D model türü: sabit, dış kaynak kullanmayan
 * test küpü. Kullanıcı yüklemeleri bu dosyaya hiç ulaşmaz; onlar yalnızca
 * MapHandle'ın rozet/click girişinden sandbox viewer'a gider (spec §10.5).
 */
export interface ProceduralCubeLayerOptions {
  readonly id: string;
  readonly position: LatLng;
  /** Mapbox/Three koordinat çerçevesinde radyan. */
  readonly rotation: { readonly x: number; readonly y: number; readonly z: number };
  /** Küp kenar uzunluğu (metre). */
  readonly scale: number;
  /** WGS84 zeminine göre metre. */
  readonly altitudeOffset: number;
  /** Adapter yalnız category === 'test' için bu doğrulamayı kullanır. */
  readonly category?: string;
}

export interface ProceduralCubeLayerHandle {
  readonly layer: mapboxgl.CustomLayerInterface;
  dispose(): void;
}

function isValidPlacement(options: ProceduralCubeLayerOptions): boolean {
  return (
    options.id.length > 0 &&
    options.id.length <= 256 &&
    Number.isFinite(options.position.lat) &&
    options.position.lat >= -90 &&
    options.position.lat <= 90 &&
    Number.isFinite(options.position.lng) &&
    options.position.lng >= -180 &&
    options.position.lng <= 180 &&
    Number.isFinite(options.rotation.x) &&
    Number.isFinite(options.rotation.y) &&
    Number.isFinite(options.rotation.z) &&
    options.scale > 0 &&
    options.scale <= 10_000 &&
    Number.isFinite(options.scale) &&
    Number.isFinite(options.altitudeOffset) &&
    options.altitudeOffset >= -10_000 &&
    options.altitudeOffset <= 10_000
  );
}

/**
 * Test küpü yerleşimi için savunma derinliği doğrulaması.
 *
 * Koordinat test-cube endpoint'i tarafından WGS84 olarak doğrulanır; burada
 * tekrar doğrulanması hatalı/bozuk public API verisinin WebGL'e girmesini
 * engeller. `category` exact match olduğundan gerçek yüklenmiş modeller
 * procedural katmana yönlendirilemez.
 */
export function isProceduralTestCubePlacement(
  options: ProceduralCubeLayerOptions,
): boolean {
  return options.category === 'test' && isValidPlacement(options);
}

function assertPlacement(options: ProceduralCubeLayerOptions): void {
  if (!isValidPlacement(options)) {
    throw new Error('procedural-cube-layer: invalid test cube placement');
  }
}

/** GPU kaynaklarını, layer onAdd edilmeden dispose edilse dahi güvenle bırakır. */
function disposeMaterial(material: THREE.Material): void {
  material.dispose();
}

/**
 * Dış URL, fetch, texture ve GLTF/GLB parser içermez.
 *
 * Mapbox'ın mercator matrix'i camera projection matrix'e uygulanır. Y ekseni
 * Mapbox'ın örnek custom-layer dönüşümüyle aynı şekilde ters çevrilir.
 */
export function createProceduralCubeLayer(
  options: ProceduralCubeLayerOptions,
): ProceduralCubeLayerHandle {
  assertPlacement(options);

  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  // MeshBasicMaterial sabit renklidir; ışık, texture veya dış kaynak yoktur.
  const material = new THREE.MeshBasicMaterial({ color: 0x2d7ff9 });
  const cube = new THREE.Mesh(geometry, material);
  const camera = new THREE.Camera();
  root.add(cube);
  scene.add(root);

  let renderer: THREE.WebGLRenderer | null = null;
  let modelMatrix: THREE.Matrix4 | null = null;
  let disposed = false;

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    geometry.dispose();
    disposeMaterial(material);
    scene.clear();
    modelMatrix = null;
    renderer?.dispose();
    renderer = null;
  };

  const layer: mapboxgl.CustomLayerInterface = {
    id: options.id,
    type: 'custom',
    renderingMode: '3d',
    onAdd(map, gl) {
      if (disposed) throw new Error('procedural-cube-layer: layer is disposed');

      const coordinate = mapboxgl.MercatorCoordinate.fromLngLat(
        { lng: options.position.lng, lat: options.position.lat },
        options.altitudeOffset,
      );
      const mercatorScale = coordinate.meterInMercatorCoordinateUnits() * options.scale;
      const rotationX = new THREE.Matrix4().makeRotationX(options.rotation.x);
      const rotationY = new THREE.Matrix4().makeRotationY(options.rotation.y);
      const rotationZ = new THREE.Matrix4().makeRotationZ(options.rotation.z);

      modelMatrix = new THREE.Matrix4()
        .makeTranslation(coordinate.x, coordinate.y, coordinate.z)
        .scale(new THREE.Vector3(mercatorScale, -mercatorScale, mercatorScale))
        .multiply(rotationX)
        .multiply(rotationY)
        .multiply(rotationZ);

      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
    },
    render(_gl, matrix) {
      if (disposed || !renderer || !modelMatrix) return;
      camera.projectionMatrix.fromArray(matrix).multiply(modelMatrix);
      renderer.resetState();
      renderer.render(scene, camera);
    },
    onRemove() {
      dispose();
    },
  };

  return { layer, dispose };
}
