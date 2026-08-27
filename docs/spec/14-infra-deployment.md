# 18. Altyapı, Secrets ve Deployment Güvenliği

## 18.1 Secrets Management

- Secrets repository’ye commit edilmez.
- .env dosyaları .gitignore içinde olmalıdır.
- Production secrets yalnızca secret manager veya güvenli environment variable üzerinden gelir.
- Mapbox secret token, DB password, JWT secret gibi değerler client bundle’a girmez.
- Secret rotation prosedürü tanımlıdır.

## 18.2 Environment Ayrımı

- development
- staging
- production

Kurallar:

- Production verisi development’da kullanılmamalı; gerekiyorsa anonymize edilmelidir.
- Environment bazlı config kullanılır.
- Production’da debug mode kapalıdır.
- Production’da verbose error kapalıdır.

## 18.3 Database Güvenliği

- DB public internet’e doğrudan açık olmaz.
- Least privilege DB user kullanılır.
- Connection pooling güvenli şekilde yönetilir.
- Backup’lar encrypted olur.
- Backup restore testi yapılır.
- Migration’lar kontrollü uygulanır.

## 18.4 Storage/CDN Güvenliği

- Public media CDN üzerinden sunulur.
- Private quarantine alanı public’e kapalıdır.
- CDN cache policy explicit olur.
- Signed URL gerekiyorsa short-lived olur.
- Executable content storage policy ile engellenir.
- Content-Disposition güvenli kullanılır.

## 18.5 Network Güvenliği

- HTTPS zorunlu
- WAF önerilir
- DDoS koruması önerilir
- Admin paneli için IP allowlist opsiyonel ama önerilir
- API gateway veya reverse proxy rate limit desteklemelidir

## 18.6 Container / Deployment Güvenliği

- Base image güncel tutulur.
- Gereksiz package kurulmaz.
- Non-root user ile çalıştırma önerilir.
- Health check tanımlıdır.
- Deployment rollback planı vardır.

---
