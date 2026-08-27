# 17. Logging, Monitoring ve Incident Response

## 17.1 Security Log Kaynakları

- Failed login
- Failed MFA
- Authorization failure
- Rate limit block
- CSRF failure
- Upload validation failure
- Malware scan failure
- Sponsorship change
- Role change
- Settings change
- Publish/unpublish
- Unexpected API errors

## 17.2 Log İçeriği

Her log kaydında mümkün oldukça:

- timestamp
- requestId
- actorId
- action
- entityType
- entityId
- cityId
- result
- ipAddress
- userAgent
- error code

## 17.3 Log Güvenliği

- Loglar secret içermez.
- Loglar PII minimizasyonu ile saklanır.
- Log access role-based olur.
- Loglar append-only veya immutable storage hedefler.
- Log retention politikası tanımlıdır.

## 17.4 Monitoring ve Alerting

Aşağıdaki durumlar için alert üretilmelidir:

- Kısa sürede çok fazla failed login
- Admin privilege escalation attempt
- Yüksek rate limit block sayısı
- Büyük sayıda upload failure
- Malware scan positive
- Sponsorship configuration anomaly
- API error spike
- Unexpected admin role change

## 17.5 Incident Response

- Security incident severity seviyeleri tanımlanır.
- Critical incident için hızlı patch süreci vardır.
- Compromised admin hesabı pasifleştirilir ve session’lar iptal edilir.
- Zararlı dosya tespitinde dosya quarantine’a alınır ve public erişimi kesilir.
- Data breach durumunda yasal bildirim süreci değerlendirilir.
- Incident post-mortem raporu hazırlanır.

---
