#!/usr/bin/env bash
# ============================================================
# İznik 3D Rehber — Geliştirme Ortamı Kurulum Scripti
# ============================================================
# Bu script:
#   1. .env.example'ı .env.local'e kopyalar (varsa atlar)
#   2. Eksik sırları (CSRF, TOTP, admin şifre) otomatik üretir
#   3. npm install çalıştırır
#   4. Prisma client'ı oluşturur
#   5 Size eksik kalan değişkenleri (Mapbox token, DB URL) gösterir
#
# Kullanım: bash scripts/setup-dev.sh
# ============================================================

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}============================================${NC}"
echo -e "${BLUE}  İznik 3D Rehber — Geliştirme Kurulumu${NC}"
echo -e "${BLUE}============================================${NC}"
echo ""

# ---- 1. .env.local oluştur ----
if [ -f .env.local ]; then
  echo -e "${YELLOW}⚠ .env.local zaten var, üzerine yazılmadı.${NC}"
  echo -e "  Mevcut dosyayı korumak için: ${GREEN}mv .env.local .env.local.backup${NC}"
  echo -e "  Sonra scripti tekrar çalıştırın."
  echo ""
else
  cp .env.example .env.local
  echo -e "${GREEN}✓ .env.local oluşturuldu (.env.example'dan kopyalandı)${NC}"
fi

# ---- 2. Sırları üret / doldur ----
# CRSF_SECRET
if grep -q "^CSRF_SECRET=$" .env.local 2>/dev/null || grep -q "^CSRF_SECRET=\"\?$\"" .env.local 2>/dev/null; then
  CSRF_SECRET=$(openssl rand -base64 32 2>/dev/null || true)
  # macOS: openssl yoksa başka yöntem
  if [ -z "$CSRF_SECRET" ]; then
    CSRF_SECRET=$(head -c 32 /dev/urandom | base64)
  fi
  # Platform bağımsız sed
  if [[ "$OSTYPE" == "darwin"* ]]; then
    sed -i '' "s|^CSRF_SECRET=.*|CSRF_SECRET=${CSRF_SECRET}|" .env.local
  else
    sed -i "s|^CSRF_SECRET=.*|CSRF_SECRET=${CSRF_SECRET}|" .env.local
  fi
  echo -e "${GREEN}✓ CSRF_SECRET üretildi${NC}"
fi

# TOTP_SECRET_ENCRYPTION_KEY
if grep -q "^TOTP_SECRET_ENCRYPTION_KEY=$" .env.local 2>/dev/null || grep -q "^TOTP_SECRET_ENCRYPTION_KEY=\"\?$\"" .env.local 2>/dev/null; then
  TOTP_KEY=$(openssl rand -base64 32 2>/dev/null || true)
  if [ -z "$TOTP_KEY" ]; then
    TOTP_KEY=$(head -c 32 /dev/urandom | base64)
  fi
  if [[ "$OSTYPE" == "darwin"* ]]; then
    sed -i '' "s|^TOTP_SECRET_ENCRYPTION_KEY=.*|TOTP_SECRET_ENCRYPTION_KEY=${TOTP_KEY}|" .env.local
  else
    sed -i "s|^TOTP_SECRET_ENCRYPTION_KEY=.*|TOTP_SECRET_ENCRYPTION_KEY=${TOTP_KEY}|" .env.local
  fi
  echo -e "${GREEN}✓ TOTP_SECRET_ENCRYPTION_KEY üretildi${NC}"
fi

# ADMIN_SEED_PASSWORD (eğer boşsa)
if grep -q "^ADMIN_SEED_PASSWORD=$" .env.local 2>/dev/null || grep -q "^ADMIN_SEED_PASSWORD=\"\?$\"" .env.local 2>/dev/null; then
  ADMIN_PASS=$(openssl rand -base64 16 2>/dev/null | tr -d '=+/ \n' | head -c 16 || true)
  if [ -z "$ADMIN_PASS" ]; then
    ADMIN_PASS=$(head -c 16 /dev/urandom | base64 | tr -d '=+/ \n' | head -c 16)
  fi
  if [[ "$OSTYPE" == "darwin"* ]]; then
    sed -i '' "s|^ADMIN_SEED_PASSWORD=.*|ADMIN_SEED_PASSWORD=${ADMIN_PASS}|" .env.local
  else
    sed -i "s|^ADMIN_SEED_PASSWORD=.*|ADMIN_SEED_PASSWORD=${ADMIN_PASS}|" .env.local
  fi
  echo -e "${GREEN}✓ ADMIN_SEED_PASSWORD üretildi${NC}"
fi

echo ""

# ---- 3. Bağımlılıkları yükle ----
echo -e "${BLUE}📦 Bağımlılıklar yükleniyor...${NC}"
if command -v npm &> /dev/null; then
  npm install
  echo -e "${GREEN}✓ npm install tamamlandı${NC}"
else
  echo -e "${RED}✗ npm bulunamadı. Node.js kurulumu: https://nodejs.org${NC}"
  exit 1
fi
echo ""

# ---- 4. Prisma client oluştur ----
echo -e "${BLUE}🗄️  Prisma client oluşturuluyor...${NC}"
if command -v npx &> /dev/null; then
  npx prisma generate 2>/dev/null && echo -e "${GREEN}✓ Prisma client oluşturuldu${NC}" || echo -e "${YELLOW}⚠ Prisma client oluşturulamadı (DB bağlantısı gerekmeyebilir)${NC}"
fi
echo ""

# ---- 5. Eksik değişkenleri göster ----
echo -e "${BLUE}============================================${NC}"
echo -e "${BLUE}  🔑 El ile doldurmanız gerekenler${NC}"
echo -e "${BLUE}============================================${NC}"
echo ""

# DATABASE_URL kontrol
if grep -q "^DATABASE_URL=$" .env.local 2>/dev/null || grep -q "^DATABASE_URL=\"\?$\"" .env.local 2>/dev/null; then
  echo -e "${YELLOW}1) DATABASE_URL — Veritabanı bağlantı adresi${NC}"
  echo -e "   Örnek (PostgreSQL): ${GREEN}postgresql://kullanici:sifre@localhost:5432/iznik_rehber${NC}"
  echo -e "   PostgreSQL yoksa Docker ile:"
  echo -e "   ${GREEN}docker run -e POSTGRES_PASSWORD=iznik -e POSTGRES_DB=iznik_rehber -p 5432:5432 -d postgres:16${NC}"
  echo ""
fi

# Mapbox token kontrol
if grep -q "^NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN=$" .env.local 2>/dev/null; then
  echo -e "${YELLOW}2) NEXT_PUBLIC_MAPBOX_PUBLIC_TOKEN — Harita için gerekli${NC}"
  echo -e "   1. https://account.mapbox.com/ adresine gidin"
  echo -e "   2. Ücretsiz hesap oluşturun"
  echo -e "   3. Access tokens bölümünden public token'ı kopyalayın"
  echo -e "   ${GREEN}Not: Mapbox ücretsiz planı aylık 50.000 harita yüklemesi içerir${NC}"
  echo ""
fi

if grep -q "^MAPBOX_SECRET_TOKEN=$" .env.local 2>/dev/null; then
  echo -e "${YELLOW}3) MAPBOX_SECRET_TOKEN — Rota optimizasyonu için (opsiyonel)${NC}"
  echo -e "   Rota özelliğini kullanmayacaksanız ROUTING_PROVIDER=local olarak bırakın"
  echo -e "   Kullanacaksanız Mapbox hesabınızdan secret token'ı alın"
  echo ""
fi

# Admin seed
ADMIN_EMAIL=$(grep "^ADMIN_SEED_EMAIL=" .env.local | cut -d= -f2)
ADMIN_PASS=$(grep "^ADMIN_SEED_PASSWORD=" .env.local | cut -d= -f2)
ADMIN_NAME=$(grep "^ADMIN_SEED_NAME=" .env.local | cut -d= -f2)
echo -e "${GREEN}✅ Admin giriş bilgileri (.env.local içinde):${NC}"
echo -e "   E-posta: ${ADMIN_EMAIL:-admin@iznik.dev}"
echo -e "   Şifre:   ${ADMIN_PASS:-(üretilemedi)}"
echo -e "   İsim:    ${ADMIN_NAME:-Admin}"
echo ""

echo -e "${BLUE}============================================${NC}"
echo -e "${GREEN}  Kurulum tamamlandı!${NC}"
echo -e "${BLUE}============================================${NC}"
echo ""
echo -e "Sonraki adımlar:"
echo -e "  1. ${GREEN}cp .env.local .env${NC} (Next.js .env'i de tanır)"
echo -e "  2. Eksik değişkenleri .env.local içinde doldurun"
echo -e "  3. ${GREEN}npx prisma migrate dev${NC} (veritabanı tablolarını oluşturur)"
echo -e "  4. ${GREEN}npm run db:seed${NC} (örnek verileri yükler)"
echo -e "  5. ${GREEN}npm run dev${NC} (geliştirme sunucusunu başlatır)"
echo -e "  6. http://localhost:3000 adresini açın"
echo ""
echo -e "Admin paneline gitmek için: ${GREEN}http://localhost:3000/admin${NC}"
echo -e "Admin girişinde yukarıdaki e-posta ve şifreyi kullanın."
echo ""