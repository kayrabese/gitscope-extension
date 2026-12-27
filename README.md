# GitScope — GitHub Repo & PR Assistant (Chrome Extension)

GitHub depolarında ve Pull Request sayfalarında yan panel (`Chrome Side Panel API`, Manifest V3) üzerinden çalışan, sıfır build gerektiren hafif ve işlevsel geliştirici eklentisi.

## Özellikler

- **Otomatik Bağlam Algılama:** Aktif GitHub sekmesindeki repo, Pull Request (`#PR`) veya açık kaynak dosyasını (`/blob/...`) anında algılar.
- **Repo Özeti (API anahtarı gerektirmez):** Yıldız/fork/issue sayıları, renkli dil dağılımı çubuğu, dosya yapısından otomatik **teknoloji yığını tespiti** ve tıklanabilir son commit listesi.
- **PR Risk Analizi (API anahtarı gerektirmez):** Açık bir PR'da değişen satır sayısı, CI/CD workflow veya güvenlik/auth dosyaları ve eksik test sinyallerine göre `Düşük / Orta / Yüksek Risk` rozeti çıkarır.
- **Hızlı Dosya Ağacı Filtresi:** Tüm depo dosya ağacında anlık arama, kategori filtreleri (`Kod`, `Test`, `Config`, `Docs`), tıklayarak dosyaya gitme ve filtrelenmiş ağacı tek tıkla kopyalama.
- **Opsiyonel Gemini AI İncelemesi:** Kendi Gemini API anahtarınla tek tıkla **Mimari Özet**, **PR Kod İncelemesi**, **Açık Dosyayı Açıkla** ve serbest soru-cevap. *(Anahtar sadece tarayıcının `chrome.storage.local` alanında saklanır.)*

## Chrome'a Yükleme (30 Saniye)

1. Chrome'da adres çubuğuna `chrome://extensions` yaz ve sağ üstten **Geliştirici modu (Developer mode)** anahtarını aç.
2. **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıkla ve bu klasörü seç (`gitscope-extension`).
3. Herhangi bir GitHub reposuna veya Pull Request sayfasına girip sağ üstteki **GitScope** ikonuna tıkla.

## Testleri Çalıştırma

```bash
node --test tests/github-utils.test.js
```
