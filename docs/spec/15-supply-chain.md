# 19. Dependency ve Supply Chain Güvenliği

## 19.1 Dependency Kuralları

- package.json ve lockfile version-pinned veya deterministic olmalıdır.
- Yeni dependency eklenmeden önce güvenlik değerlendirmesi yapılır.
- Bilinen vulnerable dependency production’a alınmaz.
- Dependency audit CI’da çalışır.
- Critical vulnerability çıkarsa patch veya mitigation zorunludur.

## 19.2 CI/CD Security Checks

CI pipeline’da olması önerilen kontroller:

- Lint
- Type check
- Unit tests
- Integration tests
- Security unit tests
- Dependency audit
- Secret scanning
- SAST
- License compliance
- Build artifact scan
- Container image scan

## 19.3 Branch Protection

- main branch protected olmalıdır.
- Pull request review zorunludur.
- CI geçmeden merge yapılmamalıdır.
- Security-sensitive changes için ekstra review önerilir.

---
