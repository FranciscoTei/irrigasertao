/**
 * IrrigaSertão 🌱 - Controlador da Interface Web
 * Cuidado inteligente para plantio e horta no semiárido.
 */

let lastPhotoCount = -1;

// Banco de fotos de exemplo para a galeria quando em modo estático sem backend
const demoPhotos = [
  { url: 'photo.svg', filename: 'horta_demo.svg', dateFormatted: 'Demonstração' }
];

document.addEventListener('DOMContentLoaded', () => {
  displayFriendlyDate();
  checkStatus();
  refreshAlbumCount();
  setInterval(checkStatus, 10000);

  // Fechar modais ao teclar Esc
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePhotoAlbum();
      closeFullPhoto();
    }
  });
});

async function refreshAlbumCount() {
  try {
    const res = await fetch('/gallery-list', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      const countEl = document.getElementById('albumCount');
      if (countEl && Array.isArray(data.photos)) {
        countEl.textContent = data.photos.length;
      }
    }
  } catch (err) {}
}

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
  const isOnline = Boolean(data.online);

  // 1. Status Geral da Placa
  const badge = document.getElementById('gardenBadge');
  const badgeText = document.getElementById('gardenStatusText');
  const photoTagCircle = document.getElementById('photoTagCircle');
  const photoTagText = document.getElementById('photoTagText');

  if (isOnline) {
    badge.className = 'garden-badge online';
    badgeText.textContent = 'Plantinha Monitorada';
    if (photoTagCircle) photoTagCircle.style.background = '';
    if (photoTagText) photoTagText.textContent = 'Foto Recente';
  } else {
    badge.className = 'garden-badge offline';
    badgeText.textContent = 'Aguardando Câmera';
    if (photoTagCircle) photoTagCircle.style.background = '#f59e0b';
    if (photoTagText) photoTagText.textContent = 'Última Foto Salva';
  }

  // 2. Umidade da Terra e Bomba
  const moisture = Number(data.soil_moisture || 0);
  const hasAnalogPct = Boolean(data.soil_analog) && data.soil_moisture !== undefined && data.soil_moisture !== null;
  const isDry = Boolean(data.soil_dry);
  const isWatering = Boolean(data.watering);

  updateUiMoistureAndPump(moisture, hasAnalogPct, isDry, isWatering, isOnline);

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

  // 5. Atualização da foto e contador do álbum se mudou
  const imgEl = document.getElementById('plantPhoto');
  if (data.has_photo) {
    if (data.photo_count !== lastPhotoCount) {
      lastPhotoCount = data.photo_count;
      reloadPlantPhoto(data.photo_url);
      refreshAlbumCount();
    }
  } else if (imgEl) {
    imgEl.classList.remove('rotated-180');
    if (!imgEl.src.includes('photo.svg')) {
      imgEl.src = 'photo.svg';
    }
  }
}

function applyCloudData() {
  const badge = document.getElementById('gardenBadge');
  const badgeText = document.getElementById('gardenStatusText');
  if (badge) badge.className = 'garden-badge offline';
  if (badgeText) badgeText.textContent = 'Aguardando Câmera';

  updateUiMoistureAndPump(0, false, false, false, false);
}

function updateUiMoistureAndPump(moisture, hasAnalogPct, isDry, isWatering, isOnline) {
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

  if (!isOnline) {
    if (soilPercentEl) soilPercentEl.textContent = 'Sem leitura';
    if (soilBarFill) {
      soilBarFill.style.width = '0%';
      soilBarFill.style.background = '';
    }
    soilPill.className = 'status-pill-sub';
    soilPill.textContent = 'Aguardando';
    soilAdvice.textContent = 'Ligue o IrrigaSertão para receber a leitura do solo em tempo real.';

    healthBanner.className = 'health-summary';
    summaryEmoji.textContent = '📡';
    summaryHeading.textContent = 'Aguardando conexão da placa...';
    summaryMessage.textContent = 'Assim que o ESP32-CAM conectar, a foto e o estado do solo serão atualizados automaticamente.';

    pumpBanner.className = 'pump-state-banner off';
    pumpTitle.textContent = 'Sistema em Espera';
    pumpText.textContent = 'Aguardando sinal do controlador para monitorar a irrigação.';
    return;
  }

  const clampedPct = Math.min(100, Math.max(0, Math.round(moisture)));

  if (isWatering) {
    if (soilPercentEl) soilPercentEl.textContent = hasAnalogPct ? `${clampedPct}%` : 'Solo Seco';
    if (soilBarFill) {
      soilBarFill.style.width = hasAnalogPct ? `${clampedPct}%` : '25%';
      soilBarFill.style.background = 'linear-gradient(90deg, #f59e0b, #38bdf8)';
    }
    soilPill.className = 'status-pill-sub';
    soilPill.textContent = 'Regando';
    soilAdvice.textContent = 'A rega está em andamento para hidratar a terra até o nível ideal.';
    
    healthBanner.className = 'health-summary watering';
    summaryEmoji.textContent = '💧';
    summaryHeading.textContent = 'Regando a sua horta agora mesmo!';
    summaryMessage.textContent = 'A água está sendo liberada automaticamente até o sensor detectar umidade no solo.';

    pumpBanner.className = 'pump-state-banner on';
    pumpTitle.textContent = 'Regando a Planta Agora 💧';
    pumpText.textContent = 'A água fresca está sendo liberada suavemente no solo.';
  } else if (isDry || (hasAnalogPct && clampedPct < 35)) {
    if (soilPercentEl) soilPercentEl.textContent = hasAnalogPct ? `${clampedPct}%` : 'Solo Seco';
    if (soilBarFill) {
      soilBarFill.style.width = hasAnalogPct ? `${clampedPct}%` : '22%';
      soilBarFill.style.background = 'linear-gradient(90deg, #ef4444, #f59e0b)';
    }
    soilPill.className = 'status-pill-sub dry';
    soilPill.textContent = 'Precisa de Água';
    soilAdvice.textContent = 'A terra está seca. A rega automática entrará em ação para hidratar o vaso.';
    
    healthBanner.className = 'health-summary thirsty';
    summaryEmoji.textContent = '🥀';
    summaryHeading.textContent = 'A plantinha precisa de água';
    summaryMessage.textContent = 'Identificamos que a terra secou. A rega automática cuidará da hidratação.';

    pumpBanner.className = 'pump-state-banner off';
    pumpTitle.textContent = 'Bomba em Repouso';
    pumpText.textContent = 'Aguardando próximo ciclo de rega.';
  } else {
    if (soilPercentEl) soilPercentEl.textContent = hasAnalogPct ? `${clampedPct}%` : 'Solo Úmido';
    if (soilBarFill) {
      soilBarFill.style.width = hasAnalogPct ? `${clampedPct}%` : '80%';
      soilBarFill.style.background = '';
    }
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
    img.classList.remove('rotated-180');
    img.src = 'photo.svg';
  };
  img.onload = () => {
    if (!img.src.includes('photo.svg')) {
      img.classList.add('rotated-180');
    } else {
      img.classList.remove('rotated-180');
    }
  };
  img.src = `${baseUrl}?t=${Date.now()}`;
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
      <img src="${p.url}" alt="${p.filename}" loading="lazy" class="${p.url.includes('photo.svg') ? '' : 'rotated-180'}">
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
    img.classList.toggle('rotated-180', !srcUrl.includes('photo.svg'));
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
