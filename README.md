# LUNAR: BEYOND — Faz 4 (PC Sürümü ve Son Cilalama)

Dünya'dan Ay'a yolculuk simülatörü. **Faz 1**'de oyuncu roketi rampada hazırlar, geri sayımı başlatır, kalkış yapar, kademeleri elle ayırır ve yörüngeye çıkar. **Faz 2** bunun üzerine park yörüngesini, Ay'a transfer ateşlemesini (TLI), yaklaşık 3 oyun günü süren ve 20 gerçek dakikada oynanan yolculuğu, rota düzeltmelerini, Ay yaklaşma kontrol listesini ve yürünebilir, mikro yerçekimli bir gemi içini ekler. **Faz 3** yolculuğu Ay yüzeyine taşır: Ay yörüngesine giriş (LOI), iniş yeri seçimi, otomatik ya da elle motorlu iniş, uzay giysisiyle yüzey keşfi (EVA), numune toplama, bilim ekipmanı ve 11 modüllü bir üs. **Faz 4** aynı oyunu PC'ye taşır: klavye/fare ve gamepad için yeniden atanabilir kontroller, fare kilidi, PC'ye özel HUD (telemetri sütunu ve yörünge haritası), beş grafik ön ayarı (DÜŞÜK → SİNEMATİK) ve tek tek grafik seçenekleri, son işleme (bloom, ACES, SSAO, FXAA/SMAA), otomatik kalite, performans katmanı, ses karışımı, erişilebilirlik seçenekleri, hata ekranı ve Windows başlatıcısı. Oyun mantığı kopyalanmadı: PC desteği yalnızca girdi, arayüz, grafik profili ve başlatıcı katmanlarında.

**Oyun bağlantısı (tarayıcıda tek tıkla oynanır):** https://16erkan26.github.io/lunar-beyond/

### Son güncelleme (v0.5.3)

- **Motor arızasında takılma düzeltildi:** Ay'a transfer (TLI) ya da başka bir uzun ateşlemede gaz %100'de tutulursa motor aşırı ısınıp arızalanıyordu. Gaz açık kaldığı için ateşleme bitmiş sayılmıyor, ekrandaki ateşleme paneli kapanmıyordu ve görev ilerleyemiyordu. Artık motor arızalanınca gaz kendiliğinden kapanır, ateşleme yarıda kalmış sayılır ve panel yeniden pencere beklemeye döner.
- **MOTORU ONAR (PC'de R):** Arızalı motor 300 °C'nin altına soğuyunca yeniden çalıştırılabilir; %40 sağlıkla döner, bir daha ısınırsa daha çabuk bozulur. Soğurken düğmede sıcaklık görünür. Otomatik görev arızayı kendisi onarır ve ateşlemeleri %90 gazla yapar. Önceden takılmış kayıtlar da bu düğmeyle kurtarılır.
- **Isınma uyarısında hız 1×'e iner:** Elle uçarken motor sıcaklık uyarısı ya da arıza olursa zaman hızlandırma 1×'e döner, böylece 50×'te uyarı gözden kaçmaz.
- **Düğmelerde tuş etiketleri (PC):** Klavye ve fare kullanırken ekrandaki düğmelerin üzerinde kısayol tuşu görünür: Ay yüzeyinde KULLAN **E**, İNŞA **B**, EKİPMAN **G**, ÜS **Tab**, KOŞ **Sol Shift**, ZIPLA **Boşluk**; uçuşta, gemi içinde ve inişte de aynı şekilde. Tuşlar Ayarlar → Kontroller'den değiştirilirse etiketler de değişir. Dokunmatik kullanımda etiketler gizlidir.

### v0.5.2

- **PC geniş pencere düzeltmesi:** Tarayıcı penceresi çok geniş ve kısa olduğunda (en/boy oranı 2,2'den büyük, örneğin geniş monitör ya da yer imleri çubuğu açık bir dizüstü) sağdaki telemetri ve yörünge haritası sütunu sola kayıp gaz çubuğunun üstüne biniyordu. Artık her zaman sağda kalır.

### v0.5.1

- **PC çökmesi düzeltildi:** Bazı Chrome/Edge sürümlerinde fareyle tıklarken çıkan `InvalidStateError: setPointerCapture` hata ekranı artık çıkmaz. İşaretçi yakalama yalnızca kolaylık amaçlıdır; tarayıcı reddederse oyun sessizce devam eder. Bu tür zararsız tarayıcı hataları artık oyunu durdurmaz.
- **Zaman hızlandırma (HIZ düğmesi, PC'de `.` nokta ya da Numpad +):** 1× → 2× → 5× → 8× → 20× → 50×. Hızlandırma fizik adımını büyütmez, aynı küçük adımdan saniyede daha çok atar; bu yüzden yörünge hesabı 1× ile aynı doğrulukta kalır. Otomatik görevin ölçülen gerçek süresi: 1×'te yaklaşık 55 dakika, 8×'te yaklaşık 7 dakika, 50×'te yaklaşık 1 dakika. Elle inişe geçtiğinizde, araç indiğinde ya da kaybolduğunda hız kendiliğinden 1×'e döner. Zayıf cihazlarda yüksek hızlar kare hızını düşürebilir.

### v0.5

- **Otomatik görev (OTO GÖREV):** Rampadan Ay yüzeyine kadar tüm yolculuğu otopilot yapar: gaz ayarı, geri sayım, kademe ayırma, Ay'a transfer ateşlemesi, rota düzeltmeleri, sistem testi, arıza onarımı, Ay yörüngesine giriş, iniş yeri seçimi (kolay yer) ve otomatik iniş. Başlangıçta ekranda **Otomatik Ay görevi** düğmesi çıkar; uçuşta sağ sütundaki **OTO GÖREV** düğmesi (PC'de **O**) aç/kapat yapar. Gaz, yunuslama, kademe, ateşleme gibi herhangi bir uçuş kontrolüne dokunduğunuz anda **kontrol size geçer**; düğmeye yeniden basınca otopilot o anki durumdan devam eder. İnişte **ELLE DEVRAL / OTOMATİK** ile iniş aracını istediğiniz an alıp geri verebilirsiniz.
- **Tam 360° kamera:** Dış kamera artık roketin üstünden ve altından (motorların altından) serbestçe döner. Yalnızca rampadayken zeminin altına inmez. Kokpitte de etrafa tam dönülebilir; iniş kamerası araca alttan da bakabilir.
- **Ay ve Dünya işaretleri:** Ay gerçek boyutunda çizildiği için uzaktan birkaç piksel kadardır; ekrandaki **AY** halkası ya da kenar oku onu ve uzaklığını gösterir (Dünya'nın arkasındaysa yazar). İşarete dokunun (PC'de **L**): kamera roketin arkasından Ay'a döner. Dünya'dan 25.000 km uzaklaşınca **DÜNYA** işareti de çıkar.
- **Mini harita (telefon):** Gaz kolunun yanında Dünya–Ay haritası: Dünya'nın gündüz/gece yüzü, Ay ve yörüngesi, tahmini yörüngeniz ve gidiş yönünüz. Dokununca büyür; köşedeki düğme Dünya / Ay / otomatik merkez arasında geçer. PC'deki büyük harita da aynı çizimi kullanır.
- **Grafik düzeltmeleri:** Dünya ve Ay ufku artık basamaklı değil (kamera ufkuna göre sıklaşan küre ağı). Boşluktaki motor alevi ekranı kaplayan turuncu bir buluta dönüşmüyor (vakumda ince ve sönük). Telefonda üstteki kutuların irtifa hücresine binmesi giderildi.

- **Teknoloji:** Three.js (WebGL2) + TypeScript + Vite. Harici doku, model ya da ses dosyası yoktur. Görseller shader ve kodla, sesler Web Audio API ile üretilir. WebGPU yalnızca algılanır (Grafik menüsünde yazar); oyun kararlı WebGL2 yolunu kullanır.
- **Platformlar:** iPhone Safari (yatay) ve PC tarayıcısı (Chrome / Edge önerilir). Aynı kayıt dosyası iki tarafta da açılır.
- **Dil:** Varsayılan Türkçe; İngilizce isteğe bağlı (Ayarlar → Dil).

---

## Kurulum ve çalıştırma

### Windows'ta tek tıkla (önerilen)

1. **Node.js** kurun (22 LTS önerilir; en az 20.19 ya da 22.12): https://nodejs.org/tr/download — kurulumda "Add to PATH" işaretli kalsın.
2. Proje klasöründe **`START_GAME.bat`** dosyasına çift tıklayın. Başlatıcı sırasıyla:
   - Node.js'in kurulu ve sürümünün yeterli olduğunu denetler (yoksa Türkçe bir mesaj ve indirme adresi gösterir),
   - bağımlılıkları **yalnızca gerekirse** kurar (`node_modules` yoksa ya da eksikse `npm ci`),
   - oyunu derler (`npm run build`),
   - `vite preview` sunucusunu `http://localhost:4173/` adresinde başlatır ve varsayılan tarayıcıyı açar.
   - Bir hata olursa pencere kapanmaz; mesaj ve olası çözüm ekranda kalır.
3. Oyunu kapatmak için siyah komut penceresini kapatın ya da **`STOP_GAME.bat`** çalıştırın (4173 ve 5173 portlarındaki sunucuyu kapatır).
4. **`START_DEV.bat`**: geliştirici modu (canlı yenileme, `http://localhost:5173/`).

> **Dürüst not:** `.bat` dosyalarını gerçek bir Windows makinesinde **çalıştıramadım** (geliştirme ortamım Linux). Kodu ve mantığını yazdım, adımlarını Linux'ta eşdeğer komutlarla (`npm ci`, `npm run build`, `vite preview --port 4173 --strictPort`) doğruladım. Port denetimi, Türkçe Windows'ta `netstat` çıktısı çevrildiği için dil bağımsız `Get-NetTCPConnection` (PowerShell) ile yapılır.

### Komut satırından (tüm sistemler)

Gereksinim: **Node.js 20.19+ ya da 22.12+** (22 ile denendi).

```bash
npm install        # bağımlılıklar
npm run dev        # geliştirme sunucusu: http://localhost:5173 (ağdan da erişilebilir, --host açık)
npm test           # birim ve entegrasyon testleri (vitest, 15 dosya, 141 test)
npm run test:mission  # yalnızca başsız tam görev testi (fırlatma → yörünge → iniş → inşa)
npm run typecheck  # yalnızca TypeScript tip denetimi
npm run build      # tip denetimi + üretim derlemesi → dist/
npm run preview    # dist/ klasörünü yerelde sunar: http://localhost:4173
```

### Önerilen tarayıcı ve donanım

- **Tarayıcı:** Google Chrome ya da Microsoft Edge (güncel). Firefox da çalışmalıdır ama gamepad titreşimi ve klavye düzeni adları (Türkçe Q/F klavyede doğru harf) yalnızca Chromium tabanlı tarayıcılarda vardır. Safari (Mac) WebGL2 ile çalışır; PC hedefi olarak denenmedi.
- **Hedef:** RTX 4050 Laptop + 12. nesil i5 sınıfı bir dizüstünde 1080p, **YÜKSEK** ön ayarda yaklaşık 60 FPS. Bu bir **hedeftir, garanti değildir**; gerçek donanımda ölçülmedi. Ölçmek için oyunda **F3** (performans katmanı: FPS, kare süresi, en kötü kare, çizim çağrısı, üçgen, geometri/doku/gölgelendirici sayısı, tahmini GPU belleği) kullanın.
- **Dizüstünde:** Tarayıcının harici GPU'yu kullandığından emin olun (Windows → Ayarlar → Ekran → Grafik → Chrome/Edge → "Yüksek performans"). Grafik menüsündeki performans katmanının son satırı kullanılan GPU'yu gösterir.
- **Asgari:** WebGL2 destekli herhangi bir GPU (entegre Intel'de ORTA/DÜŞÜK önerilir).

## iPhone'da açma

1. Bilgisayar ve iPhone aynı Wi-Fi ağında olmalı.
2. Bilgisayarda `npm run dev` çalıştırın. Vite terminalde `Network: http://192.168.x.x:5173` adresini yazar.
3. iPhone Safari'de bu adresi açın ve telefonu **yatay** tutun (dikeyde "yatay çevirin" uyarısı çıkar).
4. Tam ekrana en yakın deneyim için: Paylaş → **Ana Ekrana Ekle**. Uygulama adres çubuğu olmadan açılır. iPhone Safari, sayfa öğeleri için Fullscreen API desteklemez.
5. Ses ilk dokunuştan sonra başlar (iOS kuralı). Telefonun sessiz anahtarı açıksa Web Audio sesleri duyulmayabilir.
6. Copilot sesi tarayıcının Türkçe konuşma sesini kullanır. Ses çıkmazsa iOS'ta Türkçe bir ses indirmek gerekebilir (Ayarlar → Erişilebilirlik → Seslendirilen İçerik → Sesler). Hiç ses yoksa oyun yalnızca altyazıyla devam eder.

> Not: Yerel ağdaki `http://` adresi iOS'ta sorunsuz çalışır. Yayınlanmış sürüm ise HTTPS üzerinden sunulmalıdır; aşağıdaki üç servisin hepsi bunu otomatik yapar.

## Nasıl oynanır

1. **Yeni Yolculuk** → hazırlık aşaması başlar: yakıt dolumu (tanklar simülasyonda gerçekten dolar), sistem kontrolleri, erişim kolunun geri çekilmesi.
2. Gaz kolunu ayarlayın. Kaydırıcıdaki yeşil kesikli çizgi (**İ/A 1**), itkinin ağırlığa eşit olduğu gaz seviyesidir. Bunun altında kalırsanız roket kalkmaz.
3. **GERİ SAYIMI BAŞLAT**: T-5'te su baskı sistemi açılır, T-3'te motorlar ateşlenir, T-0'da kelepçeler açılır. Roket **yalnızca itki ağırlığı aşarsa** yükselir. Aşmıyorsa copilot uyarır; gazı artırabilir ya da **İPTAL** edebilirsiniz.
4. Uçuşta otopilot yerçekimi dönüşünü (gravity turn) uygular. ◀ ▶ düğmeleri manuel yunuslamaya geçirir, **OTO** otopilotu geri açar. Tüm görevi otopilota bırakmak için **OTO GÖREV** (bkz. "Son güncelleme").
5. Motor %100'de ısınır ve uzun yanmada hasar alır. Sıcaklık uyarısında gazı yaklaşık %90'a indirin.
6. Kademe boşalınca alarm çalar ve **KADEME AYIR** düğmesi yanıp söner. Ayırma tamamen elle yapılır. Ayrılan kademe kendi balistik yörüngesinde düşer.
7. Yörüngeye (perije ≥ 140 km) çıkınca otopilot motoru keser; **park yörüngesi** başlar ve güneş panelleri açılır.

**Faz 2 — Ay yolculuğu**

8. Ekranın ortasındaki **ateşleme göstergesi** TLI penceresine kalan süreyi, hedef vektör kadranını (turuncu halka hedef, yeşil ibre geminin burnu), kalan Δv'yi ve yakıt maliyetini gösterir. **ATEŞLE** (klavyede B) ateşlemeyi kurar: otopilot gemiyi hizalar ve pencere gelince motor kendiliğinden %90 gazla yanar. Hedef enerjiye ulaşınca motor kesilir. Ardından üçüncü kademeyi ayırın; Ay'a kadar servis modülüyle (4. kademe) gidilir.
9. Transfer yolunda zaman **sabit olarak 216 kat** hızlı akar (3 oyun günü ≈ 20 gerçek dakika). Oyuncu bunu hızlandıramaz ya da atlayamaz. Ateşleme, bekleyen düzeltme ya da kritik arıza olduğunda zaman otomatik olarak gerçek akışa döner. Görev saati her zaman oyun zamanını gösterir (`T+1 g 04:12:09`).
10. Seyrüsefer kontrolleri (TLI'dan +3, +28 ve +50 saat sonra) yörüngenin Ay'ı ıskaladığını bulursa copilot **rota düzeltmesi** ister. Bunlar simülasyondan doğar: TLI'daki küçük yönelim ve kesme hataları ile yolculuk sırasında açılan bir tahliye valfi. Normal bir yolculukta en az iki düzeltme gerekir. Göstergeden ATEŞLE'ye basın; düzeltme tamamlanınca zaman yeniden hızlanır.
11. Yolculuğun bir noktasında **soğutma pompası arızalanır**. Mühendislik odasına (en alt kat) gidip mavi panelle yedek pompaya geçin. Onarılmazsa sıcaklık kritik eşiği aşar ve zaman gerçek akışa düşer.
12. Ay'a 70.000 km kala **yaklaşma kontrol listesi** başlar: sistem testi (NAV panelinde ya da kokpitteki yeşil düğmede), Ay'a göre geriye yönelim (otopilot yapar) ve yakıt değerlendirmesi. Liste tamamlanıp 30.000 km'ye inilince **"Ay yörüngesine yaklaşıldı"** durumu gelir.

**Faz 3 — Ay'a iniş, yüzey ve üs**

13. **Ay yörüngesine giriş (LOI):** Ateşleme göstergesi LOI penceresine kalan süreyi ve gereken Δv'yi gösterir. **ATEŞLE** ile otopilot gemiyi geriye (retrograd) çevirir ve perilün yakınında servis modülünü yakar. Yörünge kapanınca motor kesilir (hedef: ~110 km perilün). Yanma eksik kalırsa (yakıt biter ya da motor erken kesilir) ve araç kapalı bir yörüngeye giremezse Ay'ın çekiminden **kaçar**: copilot bunu bildirir ve sonuç kartı çıkar. Yörünge yüzeyi keserse araç Ay'a çarpar.
14. **İniş yeri seçimi:** LOI'den birkaç saniye sonra (ya da **İNİŞ** düğmesiyle) panel açılır. Üç aday vardır: Gümüş Ova (kolay), Kuzgun Krateri Kenarı (orta), Sarp Sırtlar (zor). Her biri için eğim, kaya yoğunluğu, Güneş ve Dünya yüksekliği ve düz alan çapı gösterilir. Değerler gerçek arazi fonksiyonundan ölçülür. Yöntem olarak **Otomatik İniş** ya da **Elle İniş** seçilir.
15. **İniş:** Otopilot önce yörünge alçaltma (DOI) noktasını bekler (zaman ×216), küçük bir DOI yanmasıyla perilünü ~15 km'ye indirir, ardından motorlu inişe (PDI) başlar. Frenleme ×3 hızda, son yaklaşma gerçek zamanlıdır. Elle inişte otopilot ~500 m'de yaklaşma kapısına kadar götürür ve kontrolü size verir. **ELLE DEVRAL** ile her an kontrolü alabilir, **OTOMATİK** ile geri verebilirsiniz; araç sarsılmadan devralınır. Copilot her kararını kısa cümlelerle açıklar (DOI, PDI, takım açılışı, hedef düzeltmesi, yakıt kritik, temas).
16. **Sonuç:** Yumuşak iniş, sert iniş (hasar), devrilme, yakıt bitmesi ya da çarpma. Her birinin ayrı copilot geri bildirimi ve **Son kayıttan yeniden dene** / **Devam et** seçeneği vardır. İniş başlarken otomatik kayıt alınır; yeniden deneme oradan başlar.
17. **EVA:** **YÜZEYE ÇIK (EVA)** hava kilidini boşaltır (8 s), sonra kask içinden birinci şahıs görünüme geçilir. Düşük yerçekiminde yürüme, koşma (sekme adım) ve uzun, yavaş zıplamalar; ayak izleri kalır. Kask ekranında giysi O₂'si, sıcaklık (güneş/gölge), gemiye uzaklık, numune sayısı ve pusula (gemi işaretli) görünür. O₂ %30, %15 ve %5'te uyarır; biterse görev başarısız olur. Gemide **KULLAN** ile tüp doldurulur ve hava kilidine girilir.
18. **Numune ve kaynaklar:** Kaya, regolit ve buz (gölgede kalan krater içlerinde) numuneleri **KULLAN** ile toplanır. Kaya kırma ve regolit kazma inşa malzemesi (metal, regolit) verir; buz su verir.
19. **Ekipman:** **EKİPMAN** menüsünden bayrak, sismometre ve lazer reflektörü (en az 2'si bilim hedefi için gerekli) gemiden uzağa kurulur.
20. **Üs:** **İNŞA** menüsünde 11 modül vardır: güneş paneli, batarya, güç ünitesi, yaşam desteği, habitat, O₂ üretici, su tankı, laboratuvar, anten, depo, sera kubbesi. Önizleme yeşil (yerleştirilebilir) ya da kırmızıdır (gerekçe yazılır: eğim, çakışma, uzaklık, bağlantı, kaynak, enerji). **ONAYLA** ile inşa başlar ve süre boyunca iskele görünür. Modüllerin maliyeti, bağımlılığı (örn. habitat için yaşam desteği), güç tüketimi ya da üretimi vardır. Habitat, laboratuvar ve kubbe basınçlı tünelle, diğerleri kabloyla bağlanır. **ÜS** paneli güç dengesini, bataryayı, O₂/su döngüsünü, kaynakları, modül durumlarını ve hedefleri gösterir. Dört hedef (ilk habitat, güç dengesi, çalışan laboratuvar, iletişim) tamamlanınca bitiş ekranı gelir.

**Gemi içi**

- **GEMİ İÇİ** (I) ile kabine geçersiniz. Kokpit koltuğunda başlarsınız; **KOLTUKTAN KALK** ile ayağa kalkın.
- Motor itki üretirken ya da rampadayken gemi ivmelendiği için **yürürsünüz** (görünen yerçekimi gerçek ivmeden hesaplanır; Dünya yerçekimi taklidi yoktur). Motor kapalıyken **süzülürsünüz**: bir yüzeye değerken joystick sizi o yöne iter; tutamaklara **ETKİLEŞİM** ile tutunursunuz.
- Odalar dört katta, birbirine fiziksel olarak bağlıdır (ışınlanma yok). Katlar arasında batıdaki erişim tünelinin merdiveni kullanılır (YUKARI/AŞAĞI).
- Kapılar, nesneleri alma, bırakma ve fırlatma (fırlatınca siz de geri tepersiniz), cırt bant noktalarına sabitleme, kahve makinesi (mutfakta: bardak alın, makineye koyun, çalıştırın, dolunca alın), kokpit göstergeleri ve paneller **ETKİLEŞİM** düğmesiyle kullanılır. Düğme yalnızca yakında etkileşilebilir bir şey varken görünür.
- **NAV** (N) paneli navigasyon (Ay'a mesafe, tahmini varış, hızlar, sapma, tahmini perilün, yakıt, Δv) ve telemetriyi (batarya, güneş paneli, O₂, basınç, soğutma, sıcaklıklar, uyarılar) gösterir.

### Kontroller

Tüm klavye/fare ve gamepad atamaları **Ayarlar → Kontroller → Tuş atamaları…** menüsünden görülebilir ve değiştirilebilir. Bir eylemin kutusuna tıklayıp yeni tuşa (ya da fare düğmesine / kumanda düğmesine) basın; Esc iptal eder. Aynı bağlamda başka bir eylemde kullanılan tuş oradan alınır ve bu ekranda yazılır. **Varsayılanlara dön** tüm atamaları sıfırlar. Atamalar `lunar-beyond.controls` anahtarında saklanır. **Esc her zaman duraklatmadır** ve değiştirilemez. Ekrandaki kısayol şeridi ve fare ipuçları (düğmelerin üzerinde beklerken) atamaları canlı olarak gösterir; gamepad'e dokunduğunuzda şerit kumanda düğmelerine geçer.

**Uçuş (roket):**

| Eylem | Dokunmatik | Klavye / fare (varsayılan) | Gamepad (standart eşleme) |
|---|---|---|---|
| Gaz artır / azalt | Sol kaydırıcı | Shift / Ctrl (ya da ↑ / ↓); isteğe bağlı fare tekerleği | RT / LT |
| Tam gaz / gazı kes | MAKS / KES | Z / X | D-pad ↑ / ↓ |
| Yunuslama (yükseliş düzlemsel olduğu için tek eksen) | ◀ ▶ | W / S (ya da D / A, → / ←) | Sol çubuk |
| Kademe ayır | KADEME AYIR | **Boşluk, 2 saniye içinde iki kez** (ilk basış uyarı gösterir) | **A'yı basılı tut** (~0,6 s, ilerleme gösterilir) |
| Otopilot (yükseliş / ateşleme yönelimi) | OTO | P (ya da T) | B |
| Otomatik görev aç / kapat | OTO GÖREV (rampada: Otomatik Ay görevi) | O | — |
| Zaman hızlandırma | HIZ düğmesi | . (nokta) / Numpad + | — |
| Arızalı motoru onar | MOTORU ONAR | R | — |
| Kamerayı Ay'a çevir | AY işaretine dokun | L | — |
| Geri sayım / iptal | Ekrandaki düğmeler | Enter / Backspace | X (yalnızca geri sayım) |
| Ateşle / motoru kes | ATEŞLE / MOTORU KES | B / K | D-pad → |
| Kamera değiştir | KAMERA | C (ya da V) | Y |
| Kamerayı döndür | Ekranı sürükle | Fareyle sürükle; **orta tık** serbest bakışı (fare kilidi) açar/kapar | Sağ çubuk |
| Yakınlaştır | İki parmak | Fare tekerleği | LB / RB |
| NAV paneli / gemi içi | NAV / GEMİ İÇİ | N / I | Back / D-pad ← |
| Duraklat | II | Esc | Start |
| Hızlı kayıt / hızlı yükle | — | F5 / F9 | — |
| Performans katmanı | — | F3 | — |

**Gemi içi:** (yürürken fare kilitlenir; ilk tık imleci yakalar, Esc bırakır ve oyunu duraklatır)

| Eylem | Dokunmatik | Klavye / fare | Gamepad |
|---|---|---|---|
| Yürü | Joystick | W/A/S/D (ya da oklar) | Sol çubuk |
| Bak | Sürükle | Fare | Sağ çubuk |
| Zıpla (yerçekiminde) / yukarı süzül, merdiven | YUKARI | Boşluk | RB |
| Çömel (yerçekiminde) / aşağı süzül | AŞAĞI | Ctrl (ya da C) | LB |
| Etkileşim / koltuktan kalk | ETKİLEŞİM | E | A |
| Al / bırak | ETKİLEŞİM / BIRAK | Sol tık ya da F | L3 |
| Bırak / fırlat | BIRAK / FIRLAT | Q / sağ tık (ya da G) | B / X |

**İniş aracı:**

| Eylem | Dokunmatik | Klavye / fare | Gamepad |
|---|---|---|---|
| Gaz | Sol kaydırıcı, MAKS / KES | Shift / Ctrl, Z / X | RT / LT, D-pad ↑ / ↓ |
| Yunuslama | Joystick | W / S | Sol çubuk ↕ |
| Sapma | ◀ SAP / SAP ▶ | A / D | LB / RB |
| Yuvarlanma | Joystick | Q / E | Sol çubuk ↔ |
| İniş takımı | TAKIM | G | A |
| Duruş tutma (SAS) | DURUŞ TUTMA | H | B |
| Otopilot ↔ elle devral | ELLE DEVRAL / OTOMATİK | P (ya da M) | X |
| Kamera / gemi içi | KAMERA / GEMİ İÇİ | C / I | Y / D-pad ← |

**EVA:** (fare kilitli birinci şahıs)

| Eylem | Dokunmatik | Klavye / fare | Gamepad |
|---|---|---|---|
| Yürü / koş / zıpla | Joystick, KOŞ, ZIPLA | W/A/S/D, Shift, Boşluk | Sol çubuk, RT, A |
| Kullan (numune, kazı, hava kilidi) / yerleşimi onayla | KULLAN | E ya da sol tık | X |
| İnşa / ekipman / üs durumu | İNŞA / EKİPMAN / ÜS | B / G / Tab (ya da L) | Y / D-pad ↑ / Back |
| Döndür / vazgeç | Alt çubuk | R / Q, Backspace ya da sağ tık | D-pad → / B |

**Fare ve gamepad ayarları** (aynı menüde): fare hassasiyeti, dikey ekseni ters çevirme, fare tekerleğinin görevi (yakınlaştırma ya da uçuş/inişte gaz), gamepad ölü bölgesi, çubuk hassasiyeti, ters eksen ve titreşim. Titreşim (Chrome/Edge `vibrationActuator`): motor yanarken itkiyle orantılı sürekli titreşim, kelepçelerin açılması, kademe ayrılması, iniş teması (sert inişte daha güçlü) ve çarpışmada kısa darbeler. Gamepad takılınca/çıkınca bildirim gelir; çıkarılırsa oyun duraklar.

**Odak ve duraklatma:** Pencere odağı kaybolunca (Alt+Tab) oyun otomatik duraklar (Ayarlar → Genel'den kapatılabilir). Fare kilidi Esc ile bırakılır; tarayıcı bu Esc basışını oyuna iletmediği için kilit beklenmedik şekilde kalktığında oyun duraklatma menüsünü açar.

Her bağlamın kısa öğretici kartı yalnızca ilk seferde gösterilir.

**PC arayüzü:** Masaüstünde ayrı bir yerleşim kullanılır (telefon HUD'u küçültülmez): sağda bir **telemetri sütunu** (irtifa, hızlar, ivme, dinamik basınç, kütle, itki ve İ/A, kademe Δv'si, apoapsis/periapsis ya da Ay çevresinde apolün/perilün, basıklık, Ay uzaklığı, motor, güç ve yaşam desteği) ve altında **yörünge haritası** (anlık iki cisim konik kesiti; Dünya ya da Ay merkezli, Otomatik kipte Ay'ın etki alanına girince Ay'a geçer). Telefonun köşe hücreleri masaüstünde gizlenir; uçuş düğmeleri fareyle tıklanabilir kalır ve üzerlerinde beklerken kısayol tuşu gösterilir. Yazılar 1440p ve 4K'da orantılı büyür; 21:9 ve 32:9 ekranlarda HUD ortadaki güvenli alanda kalır. **Ayarlar → Genel → Arayüz yerleşimi** ile Otomatik / Mobil / Masaüstü seçilebilir.

---

## Mimari

```
src/
  core/      config.ts (sabit ayarlar, zaman ölçeği), game.ts (ana döngü/orkestratör), simClock.ts (zaman rejimleri),
             lunarController.ts (Faz 3: iniş/yüzey sahnesi, arayüz ve girdinin orkestrasyonu), eventBus.ts, math.ts, random.ts
  physics/   vec3.ts, constants.ts, gravity.ts, atmosphere.ts, drag.ts, integrator.ts (RK4), orbit.ts,
             kepler.ts (evrensel değişkenli Kepler), moonEphemeris.ts, patchedConic.ts, satelliteCatalog.ts, quat.ts
  rocket/    definitions.ts (araç/kademe/motor verisi), engine.ts (ateşleme, sıcaklık, sağlık),
             vehicle.ts (aktif araç), debris.ts (ayrılan kademe), guidance.ts (otopilot)
  mission/   simulation.ts (yetkili simülasyon), events.ts (olay/komut tipleri), deluge.ts, copilot.ts,
             voyage.ts (park yörüngesi → TLI → yolculuk → yaklaşma), navigation.ts (karşılaşma tahmini, düzeltme
             çözücüsü, TLI planı), shipSystems.ts (güç, yaşam desteği, soğutma arızası)
  lunar/     moonFrame.ts (Ay'a sabit dönen çerçeve, iniş yeri ENU çerçevesi), terrain.ts (prosedürel yükseklik,
             krater, kaya, albedo), landingSites.ts (3 aday), landerSim.ts (6-SD iniş aracı + ayaklar),
             landingAutopilot.ts (geri beslemeli iniş güdümü)
  surface/   surfaceSim.ts (EVA, O₂, numune, ekipman, hava kilidi), baseSim.ts (üs ekonomisi, güç, O₂/su), modules.ts
  interior/  layout.ts (odalar, kapılar, pencereler, mobilya, etkileşim noktaları), collision.ts, rigidBody.ts,
             player.ts (yürüme/merdiven/süzülme), interiorSim.ts (nesneler, kapılar, kahve, uyku/uyanma)
  render/    rendererFactory.ts, profiles.ts (DÜŞÜK/ORTA/YÜKSEK + uyarlanabilir çözünürlük),
             proceduralTextures.ts, shaders/noise.ts,
             objects/ (earth, moon, starfield, sky, ground, launchPad, tower, rocketModel, cockpit, padLayout,
                       satellites, sunGlow (parlama + lens flare), deepSpace),
             interior/ (interiorScene, displays — kabin ekranları canvas'ta çizilir),
             particles/ (particlePool, exhaustEffect, plume, delugeEffect, padCollider),
             camera/cameraRig.ts, scenes/ (menuScene, flightScene),
             lunar/ (lunarScene, terrainChunks (dörtlü ağaç LOD), surfaceObjects (kaya, ayak izi, numune, ekipman),
                     landerModel, lunarEffects (vakum alevi, balistik toz), baseModels (11 modül, tünel/kablo, önizleme))
  input/     actions.ts, inputManager.ts, keyboard.ts, gamepad.ts, pointerLook.ts, bindings.ts, device.ts
  ui/        hud.ts, interiorHud.ts (joystick, etkileşim), voyageUi.ts (ateşleme göstergesi, NAV paneli, öğretici),
             landingUi.ts (iniş yeri paneli, iniş HUD'u, sonuç ekranları), surfaceHud.ts (kask ekranı, inşa/ekipman/üs),
             format.ts, menu.ts, panels.ts, overlays.ts, subtitles.ts, dom.ts, styles.css
  audio/     audioEngine.ts, sounds.ts (motor, su, menü, kabin ambiyansı, adım/kapı/çarpma/kahve), speech.ts, gameAudio.ts
  save/      schema.ts (sürümlü format + doğrulama + göç), saveSystem.ts, settings.ts, storage.ts
  i18n/      tr.ts (kaynak), en.ts, i18n.ts
tests/       physics, rocket, mission, save, copilot, config-i18n, input-render, voyage, interior, lander, surface
```

**Temel kurallar:**

- **Simülasyon render ve girdiden tamamen bağımsızdır.** `physics/`, `rocket/`, `mission/`, `lunar/` ve `surface/` klasörleri Three.js'i ya da DOM'u hiç içe aktarmaz. `Simulation` sabit adımla (120 Hz) ilerler, `command()` ile komut alır ve `drainEvents()` ile olay üretir. Bu olaylar `EventBus` üzerinden copilot'a, sese, otomatik kayda ve arayüze dağıtılır. Testler aynı simülasyonu tarayıcısız çalıştırır.
- **Girdi soyutlaması:** Cihazlar yalnızca `Action` ve eksen değerleri üretir. Oyun döngüsü bunları simülasyon komutlarına çevirir. Yeni bir cihaz eklemek için `InputSource` arayüzünü uygulamak yeterlidir.
- **İki katmanlı render:**
  - *Uzak katman* (km birimi): gökyüzü, yıldızlar, Dünya ve Ay. Önce çizilir.
  - *Yakın katman* (metre birimi): rampa, kule, roket ve parçacıklar. Kayan orijin kullanır; araç sürekli orijinin yakınında tutulur.

  Uzak katman 384.000 km'lik mesafeleri taşır; yakın düzlemi en yakın cismin uzaklığına göre uyarlanır. Gemi içi üçüncü bir sahnedir: önce uzak katman gemi gövdesinin eksenlerine göre döndürülmüş kamerayla çizilir, sonra iç mekân. Pencereler geometride gerçek boşluk olduğu için Dünya, Ay, Güneş ve yıldızlar pencerelerden görünür.
- **Zaman ölçeği:** `core/config.ts` içindeki `TRANSLUNAR_TIME_SCALE = 216` değeri, oyun içi 3 günü 20 gerçek dakikaya sıkıştırır. Oyuncu bunu değiştiremez. `SimClock` her gerçek saniyede sabit 120 adım atar; yalnızca adım uzunluğu değişir (gerçek akışta 1/120 s, yolculukta 1,8 s). Rejim her adımdan önce yeniden belirlenir: kalkış, yörüngeye çıkış, park yörüngesi, tüm ateşlemeler, bekleyen düzeltmeler ve kritik arızalar gerçek zamanlıdır. **Gemi içi fiziği her zaman gerçek zamanlıdır** (1/60 s); insanlar yolculuk hızlanınca hızlanmaz.

### Fizik modeli (Faz 1, yükseliş)

| Konu | Model |
|---|---|
| Yerçekimi | Ters kare yasası, `μ/r²` (yükseklikle azalır) |
| Atmosfer | Üstel model (ölçek yüksekliği 8,5 km), 140 km üstü vakum |
| Sürükleme | `½ρv²·Cd·A`; hücum açısıyla Cd artar |
| İtki | Sabit kütle akışı; Isp ortam basıncına göre deniz seviyesi ile vakum arasında değişir |
| Kütle | Kütle sürekli azalır; RK4 entegratörü adım içindeki kütle değişimini de hesaba katar (roket denklemi testle doğrulandı) |
| Motor | Ateşleme süresi, gaz tepki gecikmesi, birinci dereceden ısıl model, eşik üstünde hasar ve arıza |
| Kalkış | T-0'a kadar kelepçeler tutar; sonrasında yalnızca net yukarı kuvvet pozitifse araç yükselir |
| Kademeler | Ayrılan kademe kendi kütlesi, sürüklemesi ve dönüşüyle ayrı bir cisim olarak entegre edilir |
| Sadeleştirmeler | Uçuş tek düzlemde; Dünya'nın dönüşü yok (bkz. bilinen eksikler) |

Araç verisi (`rocket/definitions.ts`): 4 kademeli genel bir ağır roket ("Selene-3") ve 4,5 t'luk kabin; toplam ~629 t. Faz 2'de Ay'a ulaşabilmesi için yeniden dengelendi: daha güçlü 1. kademe, büyütülmüş 2. ve 3. kademe ve TLI sonrası düzeltmeler ile Ay yörüngesine giriş için 25 kN'luk bir **servis modülü** (4. kademe) eklendi. Otomatik program, %92 gaz ve elle kademe ayırmayla yaklaşık 13 dakikada ~185 × 140 km'lik park yörüngesine çıkar. 3. kademe TLI'yı tamamlar (apoje ~480.000 km). Varışta servis modülünde Ay yörüngesine giriş için gerekenden fazla Δv kalır (tam yolculuk testiyle doğrulandı).

### Dünya–Ay yolculuğu modeli (Faz 2) ve sadeleştirmeler

| Konu | Model |
|---|---|
| Ay | X–Y uçuş düzleminde, aynı dönüş yönünde **dairesel** yörünge (384.400 km, gerçek ortalama açısal hız). Başlangıç evresi tohumdan türetilir. |
| Yerçekimi | **Yamalı konik (patched conic):** Ay'ın etki küresi (~66.100 km) dışında yalnızca Dünya; içinde Ay'ın çekimi artı Dünya merkezli çerçevenin ivmesi (Ay'ın Dünya'ya doğru ivmesi). Güneş çekimi yok. |
| Tahmin | Evrensel değişkenli analitik Kepler yayılımı (Stumpff fonksiyonları). Karşılaşma: yalnızca Dünya'ya göre hesaplanan koniğin hareketli Ay'a en yakın noktası (kaba tarama + altın oran inceltmesi). Sapma, işaretli **B-düzlemi çarpma parametresi** ile ölçülür; hedef 110 km perilün için b* = rₚ·√(1 + 2μ/(rₚ·v∞²)). |
| Düzeltme | Düzlem içi **en küçük normlu Δv**, sonlu farklarla Newton yinelemesi. Ateşleme gerçek itkiyle simüle edilir; eksen dışı kalan artık yeniden çözülür. |
| TLI | Park yörüngesinden Hohmann benzeri transfer; pencere, Ay'ın varışta transferin apojesinde olacağı açıyla bulunur. Kesme, hedef enerji (480.000 km apoje) ile yapılır. Küçük yönelim ve kesme hataları (tohumlu RNG) ilk düzeltmeyi doğurur. |
| Varış | 30.000 km'de "yaklaşıldı" durumu; ardından Ay etki küresi içinde son perilün ayarı ve LOI (Faz 3). |
| Sistemler | 40 kWh batarya, 3,4 kW güneş paneli (Dünya gölgesi silindir modeli), 2 kişilik O₂ tüketimi, kabin basıncı, soğutma döngüsü; tek planlı arıza: soğutma pompası (TLI'dan 7–12 saat sonra). |

Uçuş tek düzlemde kaldığı için yörüngeler düzlemseldir (Ay'ın 5°'lik eğikliği yok). Uydular ise eğik yörüngelerde 3B'dir; yalnızca görseldir.

### Ay'a iniş ve yüzey modeli (Faz 3) ve sadeleştirmeler

| Konu | Model |
|---|---|
| LOI | Servis modülünün gerçek itkisiyle (45 kN, Isp 450 s) perilün yakınında retrograd yanma. Ay'a göre koniğin apolünü hedefe inince kesilir. Yetersiz Δv: Ay etki küresinden çıkılırsa "kaçış", yörünge yüzeyi keserse çarpma. |
| Ay yerçekimi | İniş sırasında Ay'a sabit, dönen çerçevede noktasal kütle çekimi μ/r² (yüzeyde **≈ 1,62 m/s²**, testle doğrulandı) + Coriolis ve merkezkaç terimleri. Atmosfer yok. Dünya'nın gelgit etkisi ihmal edildi (yamalı konik). |
| İniş aracı | 6 serbestlik dereceli katı cisim: kuaterniyon yönelim, kütleyle ölçeklenen eylemsizlik, RCS torku (26 kN·m), kısılabilir ana motor (45 kN, %10–100, ateşleme gecikmesi 0,5 s, Isp 450 s). Kütle yakıt akışıyla azalır (testle doğrulandı). Yarı örtük Euler, yere yakınken 1/240 s alt adım. |
| İniş ayakları | 4 ayak; her biri arazi normali boyunca yay-sönümleyici (k = 60 kN/m, c = 13 kN·s/m, strok 0,5 m). Strok bitince sert dayanma ve hasar. Ayaklarda Coulomb sürtünmesi (μ = 0,6), bu yüzden araç eğimde kayabilir ve devrilebilir. Gövde, nozul ve tepe noktaları çarpma ve devrilme algılar. |
| Sonuçlar | Yumuşak: temas hızı ≤ 3,2 m/s, eğim küçük, ayak dayanmadı. Sert: 3,2–6 m/s ya da ayak dayandı (hasar). Çarpma: > 6 m/s ya da gövde teması. Devrilme: eğim > 35°. Havada yakıt biterse "yakıt bitti". |
| Otopilot | Gerçek kapalı çevrim güdüm; oyuncuyla aynı kontrolleri (gaz + RCS torku) kullanır. DOI bekleme → DOI → süzülme → PDI (durdurma ivmesi v²/2d mevcut itkinin %70'ine ulaşınca) → frenleme (kalan süre profiline göre dikey hız) → yaklaşma (hıza sınırlı konum kontrolü, kaya/eğim varsa hedef düzeltme, eğim ≤ 22°) → temas. Testler: 3 yerin hepsinde, iki yörünge yönünde yumuşak iniş (hedefe < 60 m); rastgele başlangıç koşullarıyla 30 denemelik Monte Carlo'da başarı ≥ %95; yaklaşma kapısında pilota devir ve geri alma. |
| Arazi | Deterministik prosedürel yükseklik: çok oktavlı gürültü + tohumdan krater dağılımı + kaya alanları. Görselde dörtlü ağaç LOD parçaları (32 km kökten 32–64 m'ye), yüzey eğriliği vertex shader'da uygulanır. |
| Zaman | DOI bekleme ve süzülme ×216, frenleme ×3, son yaklaşma, iniş ve yüzey gerçek zamanlı. |
| EVA | Yürüme 1,5 m/s, koşma 2,6 m/s, zıplama 1,9 m/s (Ay yerçekimiyle ~2,3 s havada). Giysi O₂'si (oyun ölçeği): boşta ~26 dk, yürürken ~20 dk, koşarken ~14 dk. Sıcaklık modeli basittir: güneşte Güneş yüksekliğine bağlı −20…+120 °C, gölgede ~−150 °C. Gemiden en fazla 2,5 km uzaklaşılabilir. |
| Üs ekonomisi | Kaynaklar: regolit, metal, su (başlangıç yükü 40/320/80 kg) ve 12 kg O₂. Güç: güneş paneli 6 kW (güneşe bağlı), güç ünitesi 8 kW, gemi 2 kW. Tüketiciler −1…−4 kW, inşa sırasında 2 kW. Batarya 12 kWh + her batarya modülü 40 kWh. Güç açığında düşük öncelikli yükler kapatılır. O₂/su döngüsü: mürettebat O₂ ve su tüketir, yaşam desteği suyun %85'ini geri kazanır, elektroliz sudan O₂ üretir (16/18 kütle oranı). |

**Sadeleştirmeler:** Ay küresel (ortalama yarıçap) ve arazi yerel bir yükseklik fonksiyonu. Ay'ın kütle düzensizlikleri (mascon) yok. Toz parçacıkları balistik ama aracı etkilemiyor. Gölge derinlik geçişinde yüzey eğriliği yok (birkaç yüz metrede ihmal edilebilir). Bazı copilot uyarıları (O₂ seviyesi, üs gücü) bekleme süresiyle tekrar edebilir; bunun dışındaki satırlar bir yolculukta yalnızca bir kez söylenir.

### Kayıt formatı

`localStorage` anahtarı `lunar-beyond.save.slot0`. Format:

```json
{ "format": "lunar-beyond.save", "version": 3, "savedAt": "ISO-8601", "build": "0.4.0-phase4",
  "simulation": { "...araç konumu/hızı/yörüngesi, saat, kademeler, voyage (aşama, düzeltmeler, kontrol listesi), systems...": "" },
  "copilot": { "fired": ["..."] },
  "interior": { "player": { "p": [], "v": [], "yaw": 0, "pitch": 0, "mode": "float" }, "props": [], "doors": {}, "coffee": {} },
  "surface": { "mode": "ship|airlock|eva", "player": {}, "o2": 1, "samples": [], "placed": [], "footprints": [], "base": { "modules": [], "resources": {} } } }
```

`simulation.lander` alanı iniş aracının ve otopilotun durumunu taşır (inişten önce `null`). Örnek kısaltılmıştır.

- Platformdan bağımsız, düz JSON. Telefonda **Ayarlar → Kaydı dışa aktar** ile indirilen dosya, PC'de **Kaydı içe aktar** ile yüklenebilir.
- İçe aktarılan dosya alan alan doğrulanır. Bozuk, yabancı ya da daha yeni sürümlü dosyalar reddedilir.
- **Göç v1 → v2** (`schema.ts`, `MIGRATIONS[1]`): Faz 1 kayıtlarına varsayılan yolculuk durumu eklenir (yörüngeye çıkılmışsa "park yörüngesi"); sistemler nominal başlar; yeni servis modülü kademesi dolu ve sönük olarak eklenir; eski kademe yakıtları yeni kapasitelere kırpılır; gemi içi `null` olur (ilk girişte varsayılan). Testle doğrulandı: Faz 1 biçimindeki uçuş ortası kayıt yüklenip uçmaya devam ediyor.
- **Göç v2 → v3** (`MIGRATIONS[2]`): Faz 2 kayıtlarına `simulation.lander = null` ve `surface = null` eklenir; Ay yörüngesi öncesi hiçbir alan değişmez. Testle doğrulandı: Faz 2 kaydı yüklenip yolculuğa devam ediyor; v1 kaydı da zincirle v3'e taşınıyor. İniş ortası ve yüzey kayıtları gidiş-dönüş testinden geçiyor.
- Otomatik kayıt şu anlarda yapılır: yeni yolculuk başlangıcı, hazırlığın bitmesi, kademe ayrılması, uzaya ulaşma, yörüngeye çıkma, park yörüngesi, TLI tamamlanması, her düzeltme, arıza onarımı, Ay etki küresine giriş, kontrol listesinin ve yaklaşmanın tamamlanması, LOI, iniş başlangıcı, iniş sonucu, hava kilidi kapanması, numune, ekipman, modül tamamlanması ve hedef, uçuşta her 60 saniyede bir ve uygulamanın arka plana alınması. Duraklat menüsünden elle de kaydedilebilir. Ayarlar ayrı bir anahtarda tutulur (`lunar-beyond.settings`, sürüm 2: Faz 1–3 ayarları korunur, yeni ses/erişilebilirlik/grafik alanları varsayılanla eklenir).
- **Faz 4:** Kayıt biçimi **değişmedi** (sürüm 3); telefon ve PC aynı dosyayı kullanır. PC'de **F5** ayrı bir hızlı kayıt yuvasına (`lunar-beyond.save.quick`, aynı biçim) yazar, **F9** oradan yükler. Gidiş-dönüş, telefon→PC aktarımı ve v1→v3 göç testleri sürüyor; başsız tam görev testi her önemli olayda (kademe, yörünge, TLI, LOI, iniş) kaydedip kayıttan devam ederek ilerler.
- **Hata ekranı:** Yakalanmamış bir hata olursa Türkçe bir ekran açılır ("Son otomatik kayıttan devam et" / "Ana menüye dön") ve hata konsola `[LUNAR: BEYOND]` önekiyle yazılır.

### Grafik profilleri

**Faz 4 ön ayarları** (Grafik menüsü; telefon ve tablette yalnızca DÜŞÜK–ORTA–YÜKSEK ve mobil sınırlar):

| Ön ayar | Doku | Gölge | Kenar yumuşatma | Son işleme | SSAO | Yansıma | Hacimsel | Bulut / atmosfer | Arazi / uydu | Görüş |
|---|---|---|---|---|---|---|---|---|---|---|
| DÜŞÜK | 1× | kapalı | kapalı | yok | — | — | — | normal | düşük | yakın |
| ORTA | 1× | 1024 PCF | kapalı | yok | — | — | — | normal | orta | normal |
| YÜKSEK (PC) | 1×, 4× anizotropi | 2048 yumuşak PCF | MSAA 4× | bloom + ACES + lens parlaması | — | — | — | ayrıntılı | yüksek | normal |
| YÜKSEK (telefon) | Faz 3 ile aynı: 2048 keskin PCF, MSAA, son işleme yok | | | | | | | | | |
| ULTRA | 2×, 16× anizotropi | 4096 yumuşak PCF | SMAA | var | var | var | var | ayrıntılı | ultra | uzak |
| SİNEMATİK | 2×, 16× | 4096 VSM (çok yumuşak) | SMAA | var (güçlü bloom) | var | var | var | ayrıntılı | ultra, %150 parçacık | uzak, %125 çözünürlük |

Tek tek ayarlanabilenler: doku kalitesi, gölge çözünürlüğü ve yumuşaklığı, SSAO, kenar yumuşatma (kapalı/MSAA/FXAA/SMAA), yansımalar, hacimsel efektler, bulut kalitesi, atmosfer saçılımı, parçacık yoğunluğu, Dünya/Ay arazi ayrıntısı, uydu ayrıntısı, görüş mesafesi, son işleme, çözünürlük ölçeği (%50–%200), kare hızı sınırı (30/60/90/120/144/sınırsız). Bir seçeneği değiştirmek ön ayarı "özel" yapar; **Ön ayar değerlerine dön** geri alır. Değişiklikler sahneler yeniden kurularak hemen uygulanır (kamera kipi korunur); yalnızca çözünürlük ölçeği ve kare sınırı değişirse sahne yeniden kurulmaz.

- **Otomatik kalite:** Önce çözünürlük ölçeği kare süresine göre küçük adımlarla değişir (uyarlanabilir çözünürlük). Ölçek en alttayken kareler birkaç pencere boyunca yine yavaşsa ön ayar **bir kademe** düşer (en fazla iki kademe, hiçbir zaman seçilenin üstüne çıkmaz). Geri yükselmek için ~24 ardışık hızlı pencere gerekir ve her değişiklikten sonra 12 saniye bekleme vardır (histerezis; gidip gelme olmaz). Menüdeyken ve duraklatılmışken ön ayar değişmez.
- **Bellek:** Değişen sahneler ve son işleme zinciri `dispose` edilir; parçacıklar sabit havuzlarda (önceden ayrılmış tamponlar) tutulur. Tahmini GPU belleği ön ayar bütçesini (DÜŞÜK 256 MB … SİNEMATİK 4000 MB) aşarsa en fazla dakikada bir uyarı çıkar. Tahmin sürücüden okunmaz; geometri, doku ve çerçeve tamponlarından hesaplanır.
- **Tarayıcının yapamadıkları:** Dikey eşitleme (vsync) tarayıcıda hep açıktır ve kapatılamaz; menüde bu yazar, yerine kare hızı sınırı vardır. TAA eklenmedi (iki katmanlı uzay sahnesinde titreme ve hayalet yapıyordu); en iyi seçenek SMAA. Gerçek kademeli gölge haritası (CSM) yok; ULTRA'da büyük (4096) ve yumuşak gölge haritası, oyuncu çevresinde daha geniş gölge kutusu kullanılır.

**Faz 1–3 tabloları** (DÜŞÜK–YÜKSEK, telefonda hâlâ geçerli):


| Profil | Piksel oranı üst sınırı | Gölge | Parçacık bütçesi | Yıldız | Küre bölümü | Uydu | Uydu 3B modeli | Etkin iç nesne | Yüzey ayrıntısı / lens flare |
|---|---|---|---|---|---|---|---|---|---|
| DÜŞÜK | 1,0 | kapalı | 900 | 1500 | 48 | 18 | yok (nokta) | 10 | yok / yok |
| ORTA | 1,5 | 1024 PCF | 2400 | 3000 | 80 | 36 | 45 km içinde | 18 | yok / yok |
| YÜKSEK | 2,0 (+MSAA) | 2048 PCF | 5000 | 6000 | 128 | 64 | 45 km içinde | 32 | var / var |

**Faz 2 görselleri:** Dünya'da prosedürel kıtalar, ayrı ve dönen bir bulut katmanı (~12 km; yüzeye bulut gölgesi düşürür), şehir ışıkları, Rayleigh benzeri atmosfer halkası (kenarda mavi, gün batımı çizgisinde turuncu, ileri saçılma). Ay'da krater ve maria, ekran türevleriyle tümsek eşleme (dokusuz normal bozma) ve Dünya ışığı. Güneş yönlü ışığın yanında kontrollü bir parlama sprite'ı çizer; Dünya ya da Ay önüne geçince analitik olarak söner (Dünya gölgesinde gemi ışığı da söner). Ayrıca Samanyolu bandı ve derin uzay arka planı var. Uydular gerçek Kepler yörüngelerinde (LEO, MEO, GEO, Molniya) uzak katmanda nokta olarak çizilir; parlaklık güneş evresine ve güneşe dönen panellerin yansımasına (parıltı) göre değişir. Yakındakiler instanced 3B gövde ve parlak panellerle çizilir. Uyarlanabilir çözünürlük Faz 1'deki gibi çalışır.

**Faz 3 bütçeleri:**

| Profil | Toz parçacığı | LOD parça ızgarası | Kare başına parça üretimi | Kaya örneği | LOD halkası |
|---|---|---|---|---|---|
| DÜŞÜK | 500 | 24×24 | 1 | 1500 | 4 |
| ORTA | 1200 | 32×32 | 2 | 3500 | 5 |
| YÜKSEK | 2500 | 48×48 | 3 | 7000 | 5 |

Yüzeyde gökyüzü siyahtır; Dünya, Güneş ve yıldızlar uzak katmandan gelir. Güneş tek yönlü ışıktır ve alçak Güneş açısıyla uzun gölgeler düşer (gölge kutusu oyuncu çevresinde ±60 m). Yakın regolit detayı ekran türevleriyle soluklaştırılır (eğik bakışta dalgalanma olmasın diye). Alçak Ay yörüngesinden bakarken uzak Ay küresine ince krater oktavları eklenir.

Profil, GPU adı, iOS olup olmadığı, çekirdek sayısı ve doku boyutu sınırına bakılarak otomatik seçilir. iPhone'da ORTA, yazılım render'da DÜŞÜK seçilir. Uyarlanabilir çözünürlük, kare süresi 1/50 saniyeyi aşınca ölçeği 0,55'e kadar düşürür; performans yettiğinde yeniden yükseltir. Hacimsel bulut ve AO gibi ağır efektler bilinçli olarak yok.

---

## Yayınlama (en basit yollar)

`vite.config.ts` içinde `base: './'` ayarlı olduğu için `dist/` klasörü herhangi bir alt yoldan çalışır. Projeyi ben hiçbir yerde yayınlamadım; aşağıdaki adımlar sizin uygulamanız içindir.

**Netlify**
- *Hızlı yol:* `npm run build`, ardından app.netlify.com → *Add new site → Deploy manually* → `dist/` klasörünü sürükleyip bırakın.
- *Git ile:* Build command `npm run build`, Publish directory `dist`.

**Vercel**
- Depoyu içe aktarın. Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`.
- Ya da CLI ile: `npx vercel` → `npx vercel --prod`.

**GitHub Pages**
- *En basit yol:* `npm run build`, ardından `npx gh-pages -d dist` (`gh-pages` dalına yükler). Depo ayarlarında Pages → Source: `gh-pages` dalını seçin.
- *Ya da GitHub Actions ile:* Pages → Source: **GitHub Actions** seçin ve resmî "Static HTML" iş akışında yolu `dist` yapın. Bu yolda iş akışının önce `npm ci && npm run build` çalıştırması gerekir.

---

## Bilinen eksikler

**v0.5 güncellemesi**

- **Otomatik görev kayda yazılmaz:** Oyunu kapatıp **Devam Et** ile açtığınızda otopilot kapalı başlar; **OTO GÖREV**'e yeniden basmanız yeterli (o anki durumdan devam eder). Otomatik görev her zaman kolay iniş yerini seçer.
- **Telefonda ikinci üst kutu gizli:** 1000 px'ten dar ekranlarda "kademe · yunuslama" kutusu gösterilmiyor (yer açmak için). Kademe sayısı yakıt göstergesinde, otopilot durumu **OTO** düğmesinde görünür.
- **Ay gerçek boyutunda:** Ay'a yaklaşana kadar küçük bir disk olarak görünür; bilerek büyütülmedi. Bulmak için AY işareti ve harita var.
- **Gerçek iPhone'da denenmedi:** Bu güncellemenin görüntüleri iPhone 13 yatay ekran öykünmesiyle ve PC tarayıcısında (yazılım render) alındı.

**Faz 4**

- **Gerçek donanımda ölçülmedi:** RTX 4050 hedefi, 1440p/4K ölçekleme, ultrawide yerleşim, gamepad titreşimi ve Windows başlatıcısı yalnızca kod ve başsız (yazılım render) testlerle denendi. Başsız SwiftShader'da 1080p ULTRA 4–5 FPS gösteriyor; bu gerçek GPU performansını yansıtmaz.
- **`.bat` dosyaları Windows'ta çalıştırılmadı** (bkz. kurulum notu).
- **Yükselişte yalnızca yunuslama var:** Faz 1–3 yükseliş fiziği tek eksenli olduğu için uçuşta A/D de yunuslamadır; sapma (A/D) ve yuvarlanma (Q/E) iniş aracında çalışır. Yeni fizik eklenmedi (kural: PC desteği oyun mantığına dokunmaz).
- **Serbest bakış uçuşta orta tıkla:** Fare kilidi yürürken (gemi içi, EVA) otomatik; uçuş ve iniş kamerasında orta tıkla açılır. Sağ tık uçuşta boş, gemi içinde "fırlat".
- **CSM ve TAA yok** (bkz. grafik bölümü). SSAO yalnızca yakın katman derinliğinden hesaplanır (uzak gezegen katmanında yok); basit 12 örnekli, normal haritası olmayan bir yaklaşımdır.
- **Yansımalar yordamsal oda ortamından:** Gerçek zamanlı küp haritası değil; three.js `RoomEnvironment` PMREM ile önceden süzülür ve düşük şiddetle uygulanır.
- **Gamepad düğmeleri Xbox adlarıyla gösterilir** (A/B/X/Y). PlayStation kumandada konumlar aynıdır, adlar farklıdır. Eksenler (çubuk/tetik) yeniden atanamaz; yalnızca düğmeler.
- **Hızlı kayıt tek yuva.** Çoklu kayıt yuvası ve kayıt listesi yok.
- **Kısayol ipuçları cihaz değişince** alttaki şeritte hemen güncellenir; düğme üstü ipuçları HUD yeniden kurulunca (dil değişimi, sahne geçişi) güncellenir.
- **Paket boyutu:** ~1,17 MB (gzip ~350 kB), kod bölme yok.


**Faz 3**

- **İniş aracı iç mekânı ayrı değil:** İniş aracında **GEMİ İÇİ** Faz 2'nin büyük kabinini açar (yalnızca motor gürültüsü değişir). Ayrı, küçük bir iniş kabini ve kabinde Ay yerçekimiyle yürüme yok.
- **Komuta/iniş modülü ayrılması yok:** LOI'den sonra servis modülü + kabin tek araç olarak iniş aracı simülasyonuna devredilir (gövde ölçüleri iniş aracına göre). Yörüngede bekleyen bir ana gemi ve dönüş yolculuğu yok.
- **Yüzey kalıcılığı sınırlı:** Ayak izleri en fazla 400 adet tutulur (en eskisi silinir). Kayalar ve krater görseli deterministik olduğu için kaydedilmez; toplanan numuneler ve kırılan kayalar kaydedilir.
- **Mürettebat tek kişi:** EVA'da tek astronot; ikinci astronot ya da gezici araç (rover) yok.
- **Ses:** Motor yalnızca kabin içi titreşim olarak duyulur (vakum). Ayak sesleri ve inşa sesleri giysi içinden iletilen boğuk sesler olarak sentezlenir; 3B konumlu değil.
- **Copilot tekrarları:** O₂ seviyesi ve üs güç uyarıları bekleme süresiyle tekrar edebilir (bilinçli). Diğer satırlar tekrar etmez.
- **Performans:** Gerçek cihazda ölçülmedi. Headless yazılım render'da (SwiftShader) yüzey 5–12 FPS gösteriyor; bu gerçek GPU performansını yansıtmaz. Paket ~1 MB (gzip ile ~277 kB); kod bölme hâlâ yok.

**Faz 2**

- **İç mekân dış modelden büyük:** Kabin 8 × 8 m tabanlı ve 4 katlı (~11,6 m). Dışarıdaki görsel roket modelinin çapı ise 3,7 m. Oynanabilirlik için bilinçli bir tutarsızlık; dış model Faz 3'te genişletilmeli.
- **Uçuş ve Ay yörüngesi tek düzlemde:** Ay'ın yörünge eğikliği, Güneş çekimi ve Ay yörüngesinin dışmerkezliği yok. Güneş yönü 3 gün boyunca sabit. Dünya görsel olarak dönmüyor (simülasyon dönmeyen Dünya kullanıyor); yalnızca bulutlar kayıyor.
- **Ateşlemeler otopilot ister:** ATEŞLE yönelimi otopilotla hizalar. Manuel yönlendirmedeyken kurulan ateşleme iptal olur (OTO'yu açın). Uçuşta gaz 0 motoru keser, gaz >0 yeniden ateşler.
- **İç fizik basit:** Nesnelerin çarpışma şekli küredir. Tepsi ve tablet gibi yassı nesneler serbest bırakıldıklarında yüzeyin birkaç santim üstünde durur (cırt banda takılıyken doğru oturur). Oyuncu dikey bir kapsüldür; kafa çarpması ve dönme yok. Süzülürken hafif bir "yüzme" itkisi oynanabilirlik için bırakıldı. Sıvı yalnızca bardak içinde bir sütun olarak çiziliyor; serbest süzülen kahve damlası yok.
- **İç aydınlatma:** Gölge yok. Güneş ışığı pencerelerden içeri vurmuyor; kabin yalnızca tavan panelleriyle aydınlanıyor.
- **Uydular yalnızca görsel:** Çarpışma yok; parlaklık yaklaşık bir modelle hesaplanıyor. Lens flare yalnızca YÜKSEK profilde ve dış görünümde var.
- **Ses:** Kabin sesleri sentez; kaynak konumuna göre 3B ses (panner) yok. Türkçe seslendirme cihazın Türkçe konuşma sentezi sesine bağlı; yoksa yalnızca altyazı gösterilir.

**Faz 1'den süren**

- Gerçek 3B yönelim dinamiği yok; tek eksenli, hız sınırlı yönelim. Dünya'nın dönüşü ve rüzgâr yok.
- Rampa zemini ile Dünya küresi arasındaki geçiş 12–32 km irtifada yumuşatılıyor. Parçacıklar sıralanmıyor.
- Gamepad için yalnızca "standard" eşleme var. Son işleme kapalıyken MSAA, WebGL bağlamı oluşturulurken seçilir; bu durumda MSAA değişikliği sayfa yeniden yüklenince uygulanır (son işleme açıkken anında). WebGPU yolu yok.

## Gelecek iyileştirmeler (isteğe bağlı)

1. **Ölçüm:** Gerçek PC'lerde (RTX 4050 Laptop, entegre Intel, 1440p/4K) F3 katmanıyla ölçüm ve ön ayar bütçelerinin buna göre ayarlanması; isteğe bağlı otomatik kıyaslama sahnesi.
2. **Grafik:** Gerçek CSM, zamansal yumuşatma (TAA) için hareket vektörlü tek katmanlı geçiş, ekran uzayı yansımaları, isteğe bağlı WebGPU yolu (three.js `WebGPURenderer`).
3. **Girdi:** Eksen yeniden atama, HOTAS/joystick, PlayStation düğme adları, tuş ipuçlarında ikon seti.
4. **Arayüz:** Çoklu kayıt yuvası ve kayıt listesi, sürüklenebilir/kapatılabilir PC panelleri, ayrıntılı NAV haritası (Ay yörüngesi, iniş yeri izi).
5. **Teknik:** Kod bölme (iç mekân, yüzey, son işleme ayrı parçalar), arazi üretimi ve navigasyonun Web Worker'a taşınması, isteğe bağlı Tauri/Electron masaüstü paketi.
6. **İçerik:** İniş aracı iç mekânı, Ay'dan kalkış ve dönüş, ikinci astronot, gezici araç.

---

## Ekran görüntüleri

`docs/screenshots/` klasöründeki görüntüler **headless Chromium'da yazılım render (SwiftShader, DÜŞÜK profil)** ile alındı. Gerçek bir iPhone'da görüntü farklı olacaktır. Faz 2 görüntüleri: `phase2-interior-cockpit.png` (kokpit, canlı ekran), `phase2-correction-burn.png` ve `phase2-correction-interior.png` (rota düzeltmesi göstergesi), `phase2-nav-telemetry.png` (NAV/TELEMETRİ), `phase2-coast-earth.png` (65.000 km'den Dünya, Güneş parlaması). Faz 3 görüntüleri (YÜKSEK profil, yine yazılım render): `phase3-site-select.png` (iniş yeri seçimi), `phase3-approach.png` (otopilotla son yaklaşma, 45 m), `phase3-landed.png` (yumuşak iniş, uzun gölgeler), `phase3-eva.png` (kask görünümü), `phase3-build-preview.png` (yeşil yerleştirme önizlemesi), `phase3-base-status.png` (üs durumu paneli).

Faz 4 görüntüleri (1920×1080, yine yazılım render): `phase4-desktop-hud.png` (PC HUD'u: telemetri sütunu, Ay merkezli yörünge haritası, F3 performans katmanı, kısayol şeridi; ULTRA), `phase4-graphics.png` (grafik menüsü), `phase4-controls.png` (tuş atama menüsü, kamera tuşu O'ya atanmış), `phase4-interior.png` (gemi içi, çömelme), `phase4-error.png` (hata ekranı).
