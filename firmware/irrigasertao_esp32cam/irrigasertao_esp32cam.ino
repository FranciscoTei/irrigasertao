#include "esp_camera.h"
#include "esp_http_server.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include "web_assets.h"

// ======================================================
// Configuracoes de Rede e Nuvem
// ======================================================
const char* WIFI_SSID = "wifi";
const char* WIFI_PASS = "87654321";

// Rede criada automaticamente se o Wi-Fi acima falhar
const char* AP_SSID   = "IrrigaSertao";
const char* AP_PASS   = "12345678";

const char* CLOUD_BASE_URL = "https://irrigasertao-site.vercel.app";

// Intervalos
const unsigned long PHOTO_INTERVAL_MS     = 5UL * 60UL * 1000UL; // 1 foto a cada 5 minutos
const unsigned long HEARTBEAT_INTERVAL_MS = 15UL * 1000UL;       // Status na nuvem a cada 15s
const unsigned long WATERING_DURATION_MS  = 5000UL;              // 5s de rega por pulso
const unsigned long WATERING_COOLDOWN_MS  = 60UL * 1000UL;       // Espera 60s entre regas

// ======================================================
// Pinagem AI-Thinker ESP32-CAM + Irrigacao
// ======================================================
#define PWDN_GPIO_NUM     32
#define RESET_GPIO_NUM    -1
#define XCLK_GPIO_NUM      0
#define SIOD_GPIO_NUM     26
#define SIOC_GPIO_NUM     27

#define Y9_GPIO_NUM       35
#define Y8_GPIO_NUM       34
#define Y7_GPIO_NUM       39
#define Y6_GPIO_NUM       36
#define Y5_GPIO_NUM       21
#define Y4_GPIO_NUM       19
#define Y3_GPIO_NUM       18
#define Y2_GPIO_NUM        5
#define VSYNC_GPIO_NUM    25
#define HREF_GPIO_NUM     23
#define PCLK_GPIO_NUM     22

#define FLASH_LED_PIN      4   // LED Flash branco (ativo em HIGH)
#define STATUS_LED_PIN    33   // LED vermelho traseiro (ativo em LOW)
#define RELAY_PIN         13   // Modulo Rele 5V (IN)
#define SOIL_DO_PIN       14   // Sensor de Umidade HL-69 (DO)

// Rele azul 1 canal geralmente ativa em LOW (mude para false se o seu ativar em HIGH)
#define RELAY_ACTIVE_LOW  true

// ======================================================
// Galeria em PSRAM (ultimas 5 fotos sem cartao SD)
// ======================================================
#define MAX_GALLERY 5

struct PhotoSlot {
  uint8_t* data;
  size_t len;
  char timestampIso[32];
  char labelBr[32];
  uint32_t seq;
};

PhotoSlot gallery[MAX_GALLERY];
int latestSlot = -1;
int galleryStored = 0;
uint32_t totalPhotos = 0;
SemaphoreHandle_t galleryMutex = NULL;

// ======================================================
// Estado do Sistema
// ======================================================
bool cameraOk = false;
bool cloudMode = false;
bool timeSynced = false;
volatile bool pendingPhoto = false;

bool soilDry = false;
int soilMoisturePct = 70;
bool watering = false;
int waterUsedMl = 0;

unsigned long wateringStartMs = 0;
unsigned long lastWateringEndMs = 0;
unsigned long lastPhotoMs = 0;
unsigned long lastHeartbeatMs = 0;

httpd_handle_t server = NULL;

// ======================================================
// Helpers de Rele, Tempo e Sensor
// ======================================================
void setRelay(bool on) {
  watering = on;
  if (RELAY_ACTIVE_LOW) {
    digitalWrite(RELAY_PIN, on ? LOW : HIGH);
  } else {
    digitalWrite(RELAY_PIN, on ? HIGH : LOW);
  }
}

void formatNow(char* isoOut, size_t isoSize, char* brOut, size_t brSize) {
  struct tm ti;
  if (timeSynced && getLocalTime(&ti, 100)) {
    strftime(isoOut, isoSize, "%Y-%m-%dT%H:%M:%S-03:00", &ti);
    strftime(brOut, brSize, "Hoje, %H:%M", &ti);
  } else {
    unsigned long s = millis() / 1000;
    unsigned long m = (s / 60) % 60;
    unsigned long h = (s / 3600) % 24;
    snprintf(isoOut, isoSize, "ha %lum %lus", s / 60, s % 60);
    snprintf(brOut, brSize, "Foto #%lu (%02lu:%02lu)", (unsigned long)(totalPhotos + 1), h, m);
  }
}

void updateSensorsAndIrrigation() {
  // HL-69 DO: HIGH = solo seco, LOW = solo umido
  // Com INPUT_PULLDOWN, se o sensor ainda nao estiver plugado le LOW (umido/seguro)
  soilDry = (digitalRead(SOIL_DO_PIN) == HIGH);
  soilMoisturePct = soilDry ? 22 : 72;

  unsigned long now = millis();
  if (watering) {
    if (now - wateringStartMs >= WATERING_DURATION_MS) {
      setRelay(false);
      lastWateringEndMs = now;
      waterUsedMl += 50;
      Serial.println("[IRRIGACAO] Ciclo concluido. Bomba desligada.");
    }
  } else if (soilDry) {
    if (lastWateringEndMs == 0 || (now - lastWateringEndMs >= WATERING_COOLDOWN_MS)) {
      setRelay(true);
      wateringStartMs = now;
      Serial.println("[IRRIGACAO] Solo seco detectado! Ligando bomba...");
    }
  }
}

// ======================================================
// Camera (Liga apenas na hora da foto para nao esquentar)
// ======================================================
void powerDownCamera() {
  esp_camera_deinit();
  pinMode(PWDN_GPIO_NUM, OUTPUT);
  digitalWrite(PWDN_GPIO_NUM, HIGH); // Desliga o sensor OV5640 (economiza energia e calor)
}

bool initCamera() {
  pinMode(PWDN_GPIO_NUM, OUTPUT);
  digitalWrite(PWDN_GPIO_NUM, LOW);
  delay(50);

  camera_config_t config;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = Y2_GPIO_NUM;
  config.pin_d1 = Y3_GPIO_NUM;
  config.pin_d2 = Y4_GPIO_NUM;
  config.pin_d3 = Y5_GPIO_NUM;
  config.pin_d4 = Y6_GPIO_NUM;
  config.pin_d5 = Y7_GPIO_NUM;
  config.pin_d6 = Y8_GPIO_NUM;
  config.pin_d7 = Y9_GPIO_NUM;
  config.pin_xclk = XCLK_GPIO_NUM;
  config.pin_pclk = PCLK_GPIO_NUM;
  config.pin_vsync = VSYNC_GPIO_NUM;
  config.pin_href = HREF_GPIO_NUM;
  config.pin_sccb_sda = SIOD_GPIO_NUM;
  config.pin_sccb_scl = SIOC_GPIO_NUM;
  config.pin_pwdn = PWDN_GPIO_NUM;
  config.pin_reset = RESET_GPIO_NUM;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.grab_mode = CAMERA_GRAB_WHEN_EMPTY;
  config.fb_count = 1;

  if (psramFound()) {
    config.frame_size = FRAMESIZE_XGA; // 1024x768
    config.jpeg_quality = 12;
    config.fb_location = CAMERA_FB_IN_PSRAM;
  } else {
    config.frame_size = FRAMESIZE_VGA;
    config.jpeg_quality = 15;
    config.fb_location = CAMERA_FB_IN_DRAM;
  }

  esp_err_t err = esp_camera_init(&config);
  if (err != ESP_OK) {
    Serial.printf("[CAMERA] Erro ao iniciar: 0x%x\n", err);
    digitalWrite(PWDN_GPIO_NUM, HIGH);
    return false;
  }
  return true;
}

bool uploadPhotoToCloud(const uint8_t* buf, size_t len) {
  if (!cloudMode || WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;

  char url[256];
  snprintf(
    url,
    sizeof(url),
    "%s/api/upload?soil_moisture=%d&soil_dry=%d&watering=%d&water_used_ml=%d&photo_count=%lu",
    CLOUD_BASE_URL,
    soilMoisturePct,
    soilDry ? 1 : 0,
    watering ? 1 : 0,
    waterUsedMl,
    (unsigned long)totalPhotos
  );

  Serial.printf("[NUVEM] Enviando foto (%u bytes) para %s...\n", (unsigned)len, CLOUD_BASE_URL);
  http.setTimeout(20000);
  if (!http.begin(client, url)) {
    Serial.println("[NUVEM] Falha ao iniciar conexao HTTPS.");
    return false;
  }

  http.addHeader("Content-Type", "image/jpeg");
  int code = http.POST((uint8_t*)buf, len);
  String resp = http.getString();
  http.end();

  if (code >= 200 && code < 300) {
    Serial.printf("[NUVEM] Foto enviada com sucesso! HTTP %d\n", code);
    return true;
  } else {
    Serial.printf("[NUVEM] Falha ao enviar foto: HTTP %d -> %s\n", code, resp.c_str());
    return false;
  }
}

void sendCloudHeartbeat() {
  if (!cloudMode || WiFi.status() != WL_CONNECTED) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;

  String url = String(CLOUD_BASE_URL) + "/api/status";
  http.setTimeout(10000);
  if (!http.begin(client, url)) return;

  http.addHeader("Content-Type", "application/json");
  char payload[200];
  snprintf(
    payload,
    sizeof(payload),
    "{\"soil_moisture\":%d,\"soil_dry\":%s,\"watering\":%s,\"water_used_ml\":%d,\"photo_count\":%lu}",
    soilMoisturePct,
    soilDry ? "true" : "false",
    watering ? "true" : "false",
    waterUsedMl,
    (unsigned long)totalPhotos
  );

  int code = http.POST(payload);
  if (code >= 200 && code < 300) {
    String resp = http.getString();
    if (resp.indexOf("\"trigger_photo\":true") >= 0) {
      Serial.println("[NUVEM] Pedido de nova foto recebido do site!");
      pendingPhoto = true;
    }
  } else {
    Serial.printf("[NUVEM] Heartbeat HTTP %d\n", code);
  }
  http.end();
}

bool captureAndStorePhoto(bool uploadToCloudNow) {
  // Liga a camera sob demanda
  if (!initCamera()) {
    return false;
  }

  // Aguarda exposicao/balanco de branco estabilizar e descarta 2 frames iniciais
  delay(250);
  for (int i = 0; i < 2; i++) {
    camera_fb_t* warmup = esp_camera_fb_get();
    if (warmup) esp_camera_fb_return(warmup);
    delay(80);
  }

  camera_fb_t* fb = esp_camera_fb_get();
  if (!fb) {
    Serial.println("[CAMERA] Falha ao capturar foto.");
    powerDownCamera();
    return false;
  }

  uint8_t* copyBuf = (uint8_t*)(psramFound() ? ps_malloc(fb->len) : malloc(fb->len));
  size_t copyLen = fb->len;
  if (copyBuf) {
    memcpy(copyBuf, fb->buf, copyLen);
  }
  esp_camera_fb_return(fb);

  // Desliga o sensor imediatamente para manter a placa fria
  powerDownCamera();

  if (!copyBuf) {
    Serial.println("[CAMERA] Sem memoria para armazenar foto.");
    return false;
  }

  char iso[32], label[32];
  formatNow(iso, sizeof(iso), label, sizeof(label));

  if (cloudMode) {
    // No modo nuvem, nao precisa manter galeria local em memoria
    totalPhotos++;
    lastPhotoMs = millis();
    Serial.printf("[CAMERA] Foto #%lu capturada (%u bytes).\n", (unsigned long)totalPhotos, (unsigned)copyLen);
    if (uploadToCloudNow) {
      uploadPhotoToCloud(copyBuf, copyLen);
    }
    free(copyBuf);
    return true;
  }

  // No modo offline (AP), guarda as ultimas 5 fotos na PSRAM para o site local
  xSemaphoreTake(galleryMutex, portMAX_DELAY);
  int nextSlot = (latestSlot + 1) % MAX_GALLERY;
  if (gallery[nextSlot].data) {
    free(gallery[nextSlot].data);
  }
  totalPhotos++;
  gallery[nextSlot].data = copyBuf;
  gallery[nextSlot].len = copyLen;
  strncpy(gallery[nextSlot].timestampIso, iso, sizeof(gallery[nextSlot].timestampIso));
  strncpy(gallery[nextSlot].labelBr, label, sizeof(gallery[nextSlot].labelBr));
  gallery[nextSlot].seq = totalPhotos;

  latestSlot = nextSlot;
  if (galleryStored < MAX_GALLERY) galleryStored++;
  xSemaphoreGive(galleryMutex);

  lastPhotoMs = millis();
  Serial.printf("[CAMERA] Foto #%lu salva localmente (%u bytes).\n", (unsigned long)totalPhotos, (unsigned)copyLen);
  return true;
}

// ======================================================
// Servidor Web Local (Mesmo site IrrigaSertao)
// ======================================================
static esp_err_t root_handler(httpd_req_t* req) {
  httpd_resp_set_type(req, "text/html; charset=utf-8");
  return httpd_resp_send(req, (const char*)INDEX_HTML, INDEX_HTML_LEN);
}

static esp_err_t css_handler(httpd_req_t* req) {
  httpd_resp_set_type(req, "text/css; charset=utf-8");
  return httpd_resp_send(req, (const char*)STYLE_CSS, STYLE_CSS_LEN);
}

static esp_err_t js_handler(httpd_req_t* req) {
  httpd_resp_set_type(req, "application/javascript; charset=utf-8");
  return httpd_resp_send(req, (const char*)APP_JS, APP_JS_LEN);
}

static esp_err_t svg_handler(httpd_req_t* req) {
  httpd_resp_set_type(req, "image/svg+xml");
  return httpd_resp_send(req, (const char*)PHOTO_SVG, PHOTO_SVG_LEN);
}

static esp_err_t status_handler(httpd_req_t* req) {
  char lastUpdated[32] = "";
  bool hasPhoto = false;

  xSemaphoreTake(galleryMutex, portMAX_DELAY);
  if (latestSlot >= 0 && gallery[latestSlot].data != NULL) {
    hasPhoto = true;
    strncpy(lastUpdated, gallery[latestSlot].timestampIso, sizeof(lastUpdated));
  }
  xSemaphoreGive(galleryMutex);

  char json[320];
  snprintf(
    json,
    sizeof(json),
    "{\"online\":true,\"soil_moisture\":%d,\"soil_dry\":%s,\"watering\":%s,"
    "\"water_used_ml\":%d,\"photo_count\":%lu,\"has_photo\":%s,\"last_updated\":\"%s\"}",
    soilMoisturePct,
    soilDry ? "true" : "false",
    watering ? "true" : "false",
    waterUsedMl,
    (unsigned long)totalPhotos,
    hasPhoto ? "true" : "false",
    lastUpdated
  );

  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  return httpd_resp_sendstr(req, json);
}

static esp_err_t photo_handler(httpd_req_t* req) {
  xSemaphoreTake(galleryMutex, portMAX_DELAY);
  if (latestSlot < 0 || gallery[latestSlot].data == NULL) {
    xSemaphoreGive(galleryMutex);
    httpd_resp_set_type(req, "image/svg+xml");
    return httpd_resp_send(req, (const char*)PHOTO_SVG, PHOTO_SVG_LEN);
  }
  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  esp_err_t res = httpd_resp_send(req, (const char*)gallery[latestSlot].data, gallery[latestSlot].len);
  xSemaphoreGive(galleryMutex);
  return res;
}

static esp_err_t gallery_photo_handler(httpd_req_t* req) {
  int idx = latestSlot;
  char query[32];
  if (httpd_req_get_url_query_str(req, query, sizeof(query)) == ESP_OK) {
    char val[8];
    if (httpd_query_key_value(query, "i", val, sizeof(val)) == ESP_OK) {
      idx = atoi(val);
    }
  }

  xSemaphoreTake(galleryMutex, portMAX_DELAY);
  if (idx < 0 || idx >= MAX_GALLERY || gallery[idx].data == NULL) {
    xSemaphoreGive(galleryMutex);
    httpd_resp_send_404(req);
    return ESP_FAIL;
  }
  httpd_resp_set_type(req, "image/jpeg");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  esp_err_t res = httpd_resp_send(req, (const char*)gallery[idx].data, gallery[idx].len);
  xSemaphoreGive(galleryMutex);
  return res;
}

static esp_err_t gallery_list_handler(httpd_req_t* req) {
  String json = "{\"photos\":[";
  bool first = true;

  xSemaphoreTake(galleryMutex, portMAX_DELAY);
  if (latestSlot >= 0) {
    for (int offset = 0; offset < galleryStored; offset++) {
      int idx = (latestSlot - offset + MAX_GALLERY) % MAX_GALLERY;
      if (gallery[idx].data != NULL) {
        if (!first) json += ",";
        first = false;
        json += "{\"url\":\"/gallery-photo?i=" + String(idx) + "&s=" + String(gallery[idx].seq) + "\",";
        json += "\"filename\":\"foto_" + String(gallery[idx].seq) + ".jpg\",";
        json += "\"dateFormatted\":\"" + String(gallery[idx].labelBr) + "\"}";
      }
    }
  }
  xSemaphoreGive(galleryMutex);

  json += "]}";
  httpd_resp_set_type(req, "application/json");
  httpd_resp_set_hdr(req, "Cache-Control", "no-store");
  return httpd_resp_sendstr(req, json.c_str());
}

static esp_err_t trigger_photo_handler(httpd_req_t* req) {
  pendingPhoto = true;
  httpd_resp_set_type(req, "application/json");
  return httpd_resp_sendstr(req, "{\"ok\":true}");
}

void startLocalServer() {
  httpd_config_t config = HTTPD_DEFAULT_CONFIG();
  config.server_port = 80;
  config.max_uri_handlers = 12;

  if (httpd_start(&server, &config) == ESP_OK) {
    httpd_uri_t u_root    = { "/", HTTP_GET, root_handler, NULL };
    httpd_uri_t u_css     = { "/style.css", HTTP_GET, css_handler, NULL };
    httpd_uri_t u_js      = { "/app.js", HTTP_GET, js_handler, NULL };
    httpd_uri_t u_svg     = { "/photo.svg", HTTP_GET, svg_handler, NULL };
    httpd_uri_t u_status  = { "/status", HTTP_GET, status_handler, NULL };
    httpd_uri_t u_photo   = { "/photo.jpg", HTTP_GET, photo_handler, NULL };
    httpd_uri_t u_glist   = { "/gallery-list", HTTP_GET, gallery_list_handler, NULL };
    httpd_uri_t u_gphoto  = { "/gallery-photo", HTTP_GET, gallery_photo_handler, NULL };
    httpd_uri_t u_trigger = { "/trigger-photo", HTTP_POST, trigger_photo_handler, NULL };

    httpd_register_uri_handler(server, &u_root);
    httpd_register_uri_handler(server, &u_css);
    httpd_register_uri_handler(server, &u_js);
    httpd_register_uri_handler(server, &u_svg);
    httpd_register_uri_handler(server, &u_status);
    httpd_register_uri_handler(server, &u_photo);
    httpd_register_uri_handler(server, &u_glist);
    httpd_register_uri_handler(server, &u_gphoto);
    httpd_register_uri_handler(server, &u_trigger);
  }
}

// ======================================================
// Setup & Loop
// ======================================================
void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println();
  Serial.println("=========================================");
  Serial.println("   IrrigaSertao - ESP32-CAM Hibrido");
  Serial.println("=========================================");

  galleryMutex = xSemaphoreCreateMutex();
  memset(gallery, 0, sizeof(gallery));

  pinMode(FLASH_LED_PIN, OUTPUT);
  digitalWrite(FLASH_LED_PIN, LOW);

  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, HIGH);

  pinMode(RELAY_PIN, OUTPUT);
  setRelay(false);

  pinMode(SOIL_DO_PIN, INPUT_PULLDOWN);

  // Testa a camera no boot e ja desliga logo em seguida para nao esquentar
  cameraOk = initCamera();
  if (cameraOk) powerDownCamera();
  Serial.printf("PSRAM: %s | Camera: %s\n", psramFound() ? "OK" : "Nao", cameraOk ? "OK (em repouso)" : "ERRO");

  // 1. Tenta conectar no Wi-Fi primeiro
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true); // Modo economico de Wi-Fi (reduz calor e consumo)
  WiFi.begin(WIFI_SSID, WIFI_PASS);

  Serial.printf("Tentando conectar ao Wi-Fi \"%s\"", WIFI_SSID);
  unsigned long startAttempt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 15000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    cloudMode = true;
    Serial.println("-----------------------------------------");
    Serial.println("MODO ONLINE (SOMENTE NUVEM - SEM SITE LOCAL)");
    Serial.printf("Atualizando: %s\n", CLOUD_BASE_URL);
    Serial.println("-----------------------------------------");

    // Sincroniza horario de Brasilia (GMT-3)
    configTime(-3 * 3600, 0, "pool.ntp.org", "time.nist.gov");
    struct tm ti;
    if (getLocalTime(&ti, 4000)) {
      timeSynced = true;
      Serial.println("[NTP] Horario sincronizado!");
    }
  } else {
    // 2. Fallback automatico: abre rede propria e hospeda o mesmo site
    cloudMode = false;
    WiFi.disconnect(true);
    delay(200);
    WiFi.mode(WIFI_AP);
    WiFi.softAP(AP_SSID, AP_PASS);
    Serial.println("-----------------------------------------");
    Serial.println("MODO OFFLINE (ACCESS POINT + SITE LOCAL)");
    Serial.printf("Wi-Fi criado: %s | Senha: %s\n", AP_SSID, AP_PASS);
    Serial.print("Acesse o site IrrigaSertao em: http://");
    Serial.println(WiFi.softAPIP());
    Serial.println("-----------------------------------------");

    startLocalServer();
  }

  updateSensorsAndIrrigation();

  // Tira a primeira foto logo no inicio (e envia para a Vercel se online)
  captureAndStorePhoto(cloudMode);
  lastHeartbeatMs = millis();
}

void loop() {
  updateSensorsAndIrrigation();

  unsigned long now = millis();

  // Foto sob demanda (botao "Tirar Nova Foto") ou a cada 5 minutos
  if (pendingPhoto || (now - lastPhotoMs >= PHOTO_INTERVAL_MS)) {
    pendingPhoto = false;
    captureAndStorePhoto(cloudMode);
  }

  // Heartbeat na nuvem a cada 15 segundos
  if (cloudMode && (now - lastHeartbeatMs >= HEARTBEAT_INTERVAL_MS)) {
    lastHeartbeatMs = now;
    sendCloudHeartbeat();
  }

  // Pisca LED traseiro suavemente indicando que esta ativo
  static unsigned long lastBlink = 0;
  if (now - lastBlink >= 2000) {
    lastBlink = now;
    digitalWrite(STATUS_LED_PIN, LOW);
    delay(40);
    digitalWrite(STATUS_LED_PIN, HIGH);
  }

  delay(20);
}
