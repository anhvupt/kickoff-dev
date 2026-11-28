const VIDEO_EXTENSIONS = ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'];

let selectedVideos = [];
let processedVideos = [];
let videoPreviews = new Map();

const selectVideosBtn = document.getElementById('selectVideosBtn');
const videoDropZone = document.getElementById('videoDropZone');
const selectedVideosDiv = document.getElementById('selectedVideos');
const videoSettingsSection = document.getElementById('videoSettingsSection');
const videoRatioSlider = document.getElementById('videoRatioSlider');
const videoRatioValue = document.getElementById('videoRatioValue');
const videoQualitySlider = document.getElementById('videoQualitySlider');
const videoQualityValue = document.getElementById('videoQualityValue');
const videoProcessBtn = document.getElementById('videoProcessBtn');
const videoProgressSection = document.getElementById('videoProgressSection');
const videoProgressFill = document.getElementById('videoProgressFill');
const videoProgressText = document.getElementById('videoProgressText');
const videoResultsSection = document.getElementById('videoResultsSection');
const videoResultsSummary = document.getElementById('videoResultsSummary');
const videoSaveBtn = document.getElementById('videoSaveBtn');
const videoReplaceBtn = document.getElementById('videoReplaceBtn');

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function formatDuration(seconds) {
  if (!seconds) return '';
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const remainder = total % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function fileNameOf(filePath) {
  return filePath.split('/').pop() || filePath.split('\\').pop();
}

async function loadVideoPreview(videoPath) {
  if (videoPreviews.has(videoPath)) {
    return videoPreviews.get(videoPath);
  }
  try {
    const preview = await window.electronAPI.getVideoPreview(videoPath);
    if (preview) {
      videoPreviews.set(videoPath, preview);
      return preview;
    }
  } catch (error) {
    console.error('Error loading video preview:', error);
  }
  return null;
}

function showVideoSettings() {
  videoSettingsSection.style.display = 'block';
  videoResultsSection.style.display = 'none';
}

selectVideosBtn.addEventListener('click', async () => {
  const videos = await window.electronAPI.selectVideos();
  if (videos && videos.length > 0) {
    selectedVideos = videos;
    await displaySelectedVideos();
    showVideoSettings();
    showNotification('Videos Selected', `Selected ${videos.length} video(s)`, 'success', 3000);
  }
});

videoDropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (e.dataTransfer.types.includes('Files')) {
    videoDropZone.classList.add('drag-over');
    e.dataTransfer.dropEffect = 'copy';
  }
});

videoDropZone.addEventListener('dragleave', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!videoDropZone.contains(e.relatedTarget)) {
    videoDropZone.classList.remove('drag-over');
  }
});

videoDropZone.addEventListener('dragend', () => {
  videoDropZone.classList.remove('drag-over');
});

videoDropZone.addEventListener('drop', async (e) => {
  e.preventDefault();
  e.stopPropagation();
  videoDropZone.classList.remove('drag-over');

  const files = Array.from(e.dataTransfer.files).filter((file) => {
    const ext = file.name.toLowerCase().split('.').pop();
    return VIDEO_EXTENSIONS.includes(ext);
  });

  if (files.length === 0) {
    showNotification(
      'Invalid Files',
      'Please drop video files only (MP4, MOV, M4V, WebM, MKV, AVI)',
      'error'
    );
    return;
  }

  const paths = [];
  for (const file of files) {
    if (!file.path || selectedVideos.includes(file.path)) continue;
    paths.push(file.path);
  }

  if (paths.length === 0) {
    showNotification('No New Videos', 'All dropped videos are already selected', 'info');
    return;
  }

  selectedVideos = [...selectedVideos, ...paths];
  await displaySelectedVideos();
  showVideoSettings();
  showNotification('Videos Added', `Added ${paths.length} video(s)`, 'success', 3000);
});

videoDropZone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    selectVideosBtn.click();
  }
});

videoRatioSlider.addEventListener('input', (e) => {
  const value = e.target.value;
  videoRatioValue.textContent = `${value}%`;
  videoRatioSlider.setAttribute('aria-valuenow', value);
});

videoQualitySlider.addEventListener('input', (e) => {
  const value = e.target.value;
  videoQualityValue.textContent = value;
  videoQualitySlider.setAttribute('aria-valuenow', value);
});

videoProcessBtn.addEventListener('click', async () => {
  if (selectedVideos.length === 0) {
    showNotification('No Videos', 'Please select videos first', 'warning');
    return;
  }

  videoSettingsSection.style.display = 'none';
  videoProgressSection.style.display = 'block';
  videoResultsSection.style.display = 'none';
  videoProgressFill.style.width = '0%';
  videoProgressText.textContent = 'Starting compression...';

  const ratio = videoRatioSlider.value / 100;
  const quality = parseInt(videoQualitySlider.value, 10);
  const stopProgress = window.electronAPI.onVideoProgress((data) => {
    const overall = ((data.index + data.percent / 100) / data.total) * 100;
    videoProgressFill.style.width = `${Math.min(overall, 100)}%`;
    videoProgressText.textContent = `Compressing ${data.fileName} (${Math.round(data.percent)}%) — ${data.index + 1}/${data.total}`;
  });

  try {
    processedVideos = await window.electronAPI.processVideos({
      videoPaths: selectedVideos,
      ratio,
      quality
    });

    const failed = processedVideos.filter((video) => video.error);
    failed.forEach((video) => {
      showNotification(
        'Processing Error',
        `${fileNameOf(video.originalPath)}: ${video.error}`,
        'error',
        5000
      );
    });

    const successful = processedVideos.length - failed.length;
    if (successful > 0) {
      showNotification(
        'Processing Complete',
        `Successfully processed ${successful} video(s)`,
        'success',
        3000
      );
    }

    videoProgressFill.style.width = '100%';
    videoProgressText.textContent = 'Complete!';
    setTimeout(showVideoResults, 400);
  } catch (error) {
    videoProgressText.textContent = `Error: ${error.message}`;
    showNotification('Processing Failed', error.message, 'error');
    console.error('Video processing error:', error);
  } finally {
    stopProgress();
  }
});

videoSaveBtn.addEventListener('click', async () => {
  if (processedVideos.length === 0) {
    showNotification('No Processed Videos', 'Please process videos first', 'warning');
    return;
  }

  const saveFolder = await window.electronAPI.selectSaveFolder();
  if (!saveFolder) return;

  try {
    videoSaveBtn.disabled = true;
    videoSaveBtn.innerHTML = '<span class="btn-icon">⏳</span> Saving...';
    const savedPaths = await window.electronAPI.saveVideos({
      processedVideos,
      saveFolder
    });
    showNotification(
      'Videos Saved',
      `Successfully saved ${savedPaths.length} video(s) to:\n${saveFolder}`,
      'success',
      6000
    );
    resetVideos();
  } catch (error) {
    showNotification('Save Failed', error.message, 'error');
    console.error('Video save error:', error);
  } finally {
    videoSaveBtn.disabled = false;
    videoSaveBtn.innerHTML = '<span class="btn-icon">💾</span> Save to Folder';
  }
});

videoReplaceBtn.addEventListener('click', async () => {
  if (processedVideos.length === 0) {
    showNotification('No Processed Videos', 'Please process videos first', 'warning');
    return;
  }

  const confirmed = await showConfirm(
    'Replace Original Videos?',
    `Replace ${processedVideos.filter((video) => !video.error).length} video(s) with compressed MP4 files? Backup copies are created with a "_backup" suffix.`
  );
  if (!confirmed) return;

  try {
    videoReplaceBtn.disabled = true;
    videoReplaceBtn.innerHTML = '<span class="btn-icon">⏳</span> Replacing...';
    const replacedPaths = await window.electronAPI.replaceVideos({ processedVideos });
    showNotification(
      'Videos Replaced',
      `Replaced ${replacedPaths.length} video(s). Backup copies were created.`,
      'success',
      6000
    );
    resetVideos();
  } catch (error) {
    showNotification('Replace Failed', error.message, 'error');
    console.error('Video replace error:', error);
  } finally {
    videoReplaceBtn.disabled = false;
    videoReplaceBtn.innerHTML = '<span class="btn-icon">🔄</span> Replace Originals';
  }
});

async function displaySelectedVideos() {
  selectedVideosDiv.innerHTML = '';
  if (selectedVideos.length === 0) return;

  for (const videoPath of selectedVideos) {
    const item = document.createElement('div');
    item.className = 'image-item';
    item.setAttribute('role', 'listitem');
    item.setAttribute('tabindex', '0');
    const fileName = fileNameOf(videoPath);

    item.innerHTML = `
      <div style="height: 120px; display: flex; align-items: center; justify-content: center; color: var(--text-muted); background: var(--bg-tertiary); border-radius: 4px;">
        <span>Loading...</span>
      </div>
      <div class="image-item-info">${escapeHtml(fileName)}</div>
      <button class="image-item-remove" aria-label="Remove ${escapeHtml(fileName)}" tabindex="0">×</button>
    `;
    selectedVideosDiv.appendChild(item);

    const preview = await loadVideoPreview(videoPath);
    const previewBox = item.querySelector('div');
    if (preview?.dataUrl) {
      previewBox.innerHTML = `<img src="${preview.dataUrl}" alt="${escapeHtml(fileName)}" loading="lazy">`;
    } else {
      previewBox.innerHTML = '<span style="color: var(--text-muted);">No preview</span>';
    }

    const info = item.querySelector('.image-item-info');
    const meta = [preview?.duration ? formatDuration(preview.duration) : '', preview?.size ? formatBytes(preview.size) : '']
      .filter(Boolean)
      .join(' · ');
    info.textContent = meta ? `${fileName}\n${meta}` : fileName;
    info.style.whiteSpace = 'pre-line';

    const removeBtn = item.querySelector('.image-item-remove');
    const remove = (event) => {
      event.preventDefault();
      event.stopPropagation();
      removeVideo(videoPath);
    };
    removeBtn.addEventListener('click', remove);
    removeBtn.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') remove(event);
    });
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Delete' || event.key === 'Backspace') remove(event);
    });
  }
}

function removeVideo(videoPath) {
  selectedVideos = selectedVideos.filter((item) => item !== videoPath);
  videoPreviews.delete(videoPath);
  displaySelectedVideos();
  if (selectedVideos.length === 0) {
    videoSettingsSection.style.display = 'none';
  }
  showNotification('Video Removed', 'Video removed from selection', 'info', 2000);
}

function showVideoResults() {
  videoProgressSection.style.display = 'none';
  videoResultsSection.style.display = 'block';

  const successful = processedVideos.filter((video) => !video.error);
  const failed = processedVideos.length - successful.length;
  let summary = `Processed ${successful.length} video(s) successfully.`;
  if (failed > 0) summary += ` ${failed} failed.`;

  if (successful.length > 0) {
    const originalSize = successful.reduce((sum, video) => sum + (video.originalSize || 0), 0);
    const newSize = successful.reduce((sum, video) => sum + (video.size || 0), 0);
    const smaller = originalSize > 0 ? ((1 - newSize / originalSize) * 100) : 0;
    const change =
      smaller >= 0
        ? `${smaller.toFixed(1)}% smaller`
        : `${Math.abs(smaller).toFixed(1)}% larger`;
    summary += `\n${formatBytes(originalSize)} → ${formatBytes(newSize)} (${change})`;
  }

  videoResultsSummary.textContent = summary;
}

function resetVideos() {
  selectedVideos = [];
  processedVideos = [];
  videoPreviews.clear();
  selectedVideosDiv.innerHTML = '';
  videoSettingsSection.style.display = 'none';
  videoProgressSection.style.display = 'none';
  videoResultsSection.style.display = 'none';
  videoRatioSlider.value = 100;
  videoRatioValue.textContent = '100%';
  videoQualitySlider.value = 85;
  videoQualityValue.textContent = '85';
  videoProgressFill.style.width = '0%';
}
