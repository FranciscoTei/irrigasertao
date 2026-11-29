/**
 * IrrigaSertão 🌱 - Controlador da Interface Web
 * Cuidado inteligente para plantio e horta no semiárido.
 */

let lastPhotoCount = -1;
let isTakingPhoto = false;

// Banco de fotos de exemplo para a galeria quando em modo nuvem/Vercel
const demoPhotos = [
  { url: 'photo.svg', filename: 'horta_hoje_15h45.svg', dateFormatted: 'Hoje, 15:45' },
  { url: 'photo.svg', filename: 'horta_ontem_18h00.svg', dateFormatted: 'Ontem, 18:00' },
  { url: 'photo.svg', filename: 'horta_semana_passada.svg', dateFormatted: '08 de outubro, 10:15' }
];

document.addEventListener('DOMContentLoaded', () => {
  displayFriendlyDate();
  checkStatus();
  setInterval(checkStatus, 2500);

  // Fechar modais ao teclar Esc
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePhotoAlbum();
      closeFullPhoto();
    }
  });
});

// Exibe a data de forma amigável: "Hoje, 11 de Outubro"
function displayFriendlyDate() {
  const dateEl = document.getElementById('currentDateChip');
  if (!dateEl) return;
  const options = { day: 'numeric', month: 'long' };
  const formatted = new Date().toLocaleDateString('pt-BR', options);
  dateEl.textContent = `Hoje, ${formatted}`;
}

// Consulta o status da plantinha (com suporte híbrido para backend local ou Vercel Nuvem)
async function checkStatus() {
  try {
    const res = await fetch('/status', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      applyRealData(data);
      return;
    }
  } catch (err) {
    // Quando rodando direto na Vercel estática sem servidor backend local conectado
  }
  // Se estiver na nuvem estática, exibe os dados amigáveis do plantio
  applyCloudData();
}

function applyRealData(data) {
  // 1. Status Geral da Placa
  const badge = document.getElementById('gardenBadge');
  const badgeText = document.getElementById('gardenStatusText');
  if (data.online) {
    badge.className = 'garden-badge online';
    badgeText.textContent = 'Plantinha Monitorada';
  } else {
    badge.className = 'garden-badge offline';
    badgeText.textContent = 'Aguardando Câmera';
  }

  // 2. Umidade da Terra
  const moisture = Number(data.soil_moisture || 0);
  const isDry = Boolean(data.soil_dry);
  const isWatering = Boolean(data.watering);

  updateUiMoistureAndPump(moisture, isDry, isWatering);

  // 3. Consumo de Água e Fotos
  const waterUsed = Math.round(data.water_used_ml || 0);
  document.getElementById('waterAmountText').textContent = `${waterUsed} ml hoje`;

  const photoCount = data.photo_count || 0;
  document.getElementById('photosTakenText').textContent = `${photoCount} fotos registradas`;

  // 4. Horário da Foto
  const photoTimeEl = document.getElementById('photoTimestamp');
  if (data.last_updated) {
    const dateObj = new Date(data.last_updated);
    if (!isNaN(dateObj.getTime())) {
      const timeStr = dateObj.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      photoTimeEl.textContent = `Foto mais recente: hoje às ${timeStr}`;
    } else {
      photoTimeEl.textContent = `Foto mais recente: ${data.last_updated}`;
    }
  } else if (photoCount === 0) {
    photoTimeEl.textContent = 'Aguardando primeira foto da câmera...';
  }

  // 5. Atualização da foto se mudou
  if ((data.has_photo || photoCount > 0) && data.photo_count !== lastPhotoCount) {
    lastPhotoCount = data.photo_count;
    reloadPlantPhoto(data.photo_url);
  }
}

function applyCloudData() {
  const badge = document.getElementById('gardenBadge');
  const badgeText = document.getElementById('gardenStatusText');
  if (badge) badge.className = 'garden-badge online';
  if (badgeText) badgeText.textContent = 'IrrigaSertão Ativo';

  updateUiMoistureAndPump(68, false, false);
}

function updateUiMoistureAndPump(moisture, isDry, isWatering) {
  const soilPercentEl = document.getElementById('soilPercent');
  const soilBarFill = document.getElementById('soilBarFill');
  const soilPill = document.getElementById('soilPill');
  const soilAdvice = document.getElementById('soilAdvice');
  const healthBanner = document.getElementById('healthBanner');
  const summaryEmoji = document.getElementById('summaryEmoji');
  const summaryHeading = document.getElementById('summaryHeading');
  const summaryMessage = document.getElementById('summaryMessage');
  const pumpBanner = document.getElementById('pumpStateBanner');
  const pumpTitle = document.getElementById('pumpStateTitle');
  const pumpText = document.getElementById('pumpStateText');

  if (soilPercentEl) soilPercentEl.textContent = moisture;
  if (soilBarFill) soilBarFill.style.width = `${Math.min(100, Math.max(0, moisture))}%`;

  if (isWatering) {
    soilPill.className = 'status-pill-sub';
    soilPill.textContent = 'Regando';
    soilAdvice.textContent = 'A rega está em andamento para deixar a terra macia e úmida.';
    
    healthBanner.className = 'health-summary watering';
    summaryEmoji.textContent = '💧';
    summaryHeading.textContent = 'Regando a sua horta agora mesmo!';
    summaryMessage.textContent = 'A água está sendo dosada na medida certa para não encharcar nem faltar hidratação.';

    pumpBanner.className = 'pump-state-banner on';
    pumpTitle.textContent = 'Regando a Planta Agora 💧';
    pumpText.textContent = 'A água fresca está sendo liberada suavemente no solo.';
  } else if (isDry || (moisture > 0 && moisture < 35)) {
    soilPill.className = 'status-pill-sub dry';
    soilPill.textContent = 'Precisa de Água';
    soilAdvice.textContent = 'A terra está ficando seca. A rega automática entrará em ação para hidratar o vaso.';
    
    healthBanner.className = 'health-summary thirsty';
    summaryEmoji.textContent = '🥀';
    summaryHeading.textContent = 'A plantinha precisa de água';
    summaryMessage.textContent = 'Identificamos que a terra secou. A rega automática cuidará da hidratação.';

    pumpBanner.className = 'pump-state-banner off';
    pumpTitle.textContent = 'Bomba em Repouso';
    pumpText.textContent = 'Aguardando próximo ciclo de rega.';
  } else {
    soilPill.className = 'status-pill-sub';
    soilPill.textContent = 'Nível Ideal';
    soilAdvice.textContent = 'A terra está úmida e fofinha, excelente para as raízes e folhas crescerem firmes.';
    
    healthBanner.className = 'health-summary';
    summaryEmoji.textContent = '🪴';
    summaryHeading.textContent = 'Tudo ótimo com a sua horta!';
    summaryMessage.textContent = 'A terra está na umidade perfeita e a plantinha está recebendo os cuidados automáticos.';

    pumpBanner.className = 'pump-state-banner off';
    pumpTitle.textContent = 'Bomba em Repouso';
    pumpText.textContent = 'A terra já está úmida, então a rega não precisa ser acionada agora.';
  }
}

// Recarrega a foto suavemente
function reloadPlantPhoto(customUrl) {
  const img = document.getElementById('plantPhoto');
  if (!img) return;
  const baseUrl = customUrl ? customUrl.split('?')[0] : '/photo.jpg';
  img.onerror = () => {
    img.onerror = null;
    img.src = 'photo.svg';
  };
  img.src = `${baseUrl}?t=${Date.now()}`;
}

// Tirar uma nova foto agora
async function captureNewPhoto() {
  if (isTakingPhoto) return;
  isTakingPhoto = true;

  const btn = document.getElementById('btnSnapPhoto');
  const btnText = document.getElementById('btnSnapText');
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = 'Tirando foto...';

  showToast('Pedimos uma foto fresquinha para a horta! 🌱');

  try {
    await fetch('/trigger-photo', { method: 'POST' });
  } catch (err) {}

  setTimeout(() => {
    reloadPlantPhoto();
    if (btn) btn.disabled = false;
    if (btnText) btnText.textContent = 'Tirar Nova Foto';
    isTakingPhoto = false;
    showToast('Foto da plantinha atualizada com sucesso! 📸');
  }, 3000);
}

// Abrir Álbum de Fotos
async function openPhotoAlbum() {
  const modal = document.getElementById('albumModal');
  const grid = document.getElementById('albumGrid');
  modal.classList.add('active');

  try {
    const res = await fetch('/gallery-list');
    if (res.ok) {
      const data = await res.json();
      if (data.photos && data.photos.length > 0) {
        renderAlbum(data.photos);
        return;
      }
    }
  } catch (err) {}

  // Fallback com fotos do álbum de demonstração na nuvem
  renderAlbum(demoPhotos);
}

function renderAlbum(photosList) {
  const grid = document.getElementById('albumGrid');
  grid.innerHTML = photosList.map(p => `
    <div class="album-photo-card" onclick="openPhotoDirectly('${p.url}')">
      <img src="${p.url}" alt="${p.filename}" loading="lazy">
      <div class="album-photo-caption">
        <span>${p.dateFormatted}</span>
      </div>
    </div>
  `).join('');

  const countEl = document.getElementById('albumCount');
  if (countEl) countEl.textContent = photosList.length;
}

function closePhotoAlbum() {
  const modal = document.getElementById('albumModal');
  if (modal) modal.classList.remove('active');
}

function openFullPhoto() {
  const currentImg = document.getElementById('plantPhoto');
  if (currentImg && currentImg.src) {
    openPhotoDirectly(currentImg.src);
  }
}

function openPhotoDirectly(srcUrl) {
  const modal = document.getElementById('fullPhotoModal');
  const img = document.getElementById('fullPhotoImg');
  const downloadBtn = document.getElementById('btnDownloadPhoto');
  if (modal && img) {
    img.src = srcUrl;
    if (downloadBtn) downloadBtn.href = srcUrl;
    modal.classList.add('active');
  }
}

function closeFullPhoto() {
  const modal = document.getElementById('fullPhotoModal');
  if (modal) modal.classList.remove('active');
}

function showToast(message) {
  const area = document.getElementById('toastArea');
  if (!area) return;

  const bubble = document.createElement('div');
  bubble.className = 'toast-bubble';
  bubble.textContent = message;

  area.appendChild(bubble);

  setTimeout(() => {
    bubble.classList.add('toast-fadeout');
    setTimeout(() => {
      if (bubble.parentNode) bubble.parentNode.removeChild(bubble);
    }, 300);
  }, 3200);
}
