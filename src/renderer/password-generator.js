(function () {
  const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const NUMBERS = '0123456789';
  const SYMBOLS = '!@#$%^&*()_+-=[]{}|;:,.<>?';

  const generatedPassword = document.getElementById('generatedPassword');
  const passwordStrengthBadge = document.getElementById('passwordStrengthBadge');
  const regeneratePasswordBtn = document.getElementById('regeneratePasswordBtn');
  const copyPasswordBtn = document.getElementById('copyPasswordBtn');
  const passwordLengthSlider = document.getElementById('passwordLengthSlider');
  const passwordLengthValue = document.getElementById('passwordLengthValue');
  const passwordLengthMinus = document.getElementById('passwordLengthMinus');
  const passwordLengthPlus = document.getElementById('passwordLengthPlus');
  const pwdUpper = document.getElementById('pwdUpper');
  const pwdLower = document.getElementById('pwdLower');
  const pwdNumbers = document.getElementById('pwdNumbers');
  const pwdSymbols = document.getElementById('pwdSymbols');

  if (
    !generatedPassword ||
    !passwordStrengthBadge ||
    !passwordLengthSlider ||
    !pwdUpper ||
    !pwdLower ||
    !pwdNumbers ||
    !pwdSymbols
  ) {
    return;
  }

  function getPoolSize(upper, lower, num, sym) {
    let n = 0;
    if (upper) n += UPPER.length;
    if (lower) n += LOWER.length;
    if (num) n += NUMBERS.length;
    if (sym) n += SYMBOLS.length;
    return n;
  }

  function randomCharFrom(set) {
    return set[Math.floor(Math.random() * set.length)];
  }

  function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function generatePassword(length, upper, lower, num, sym) {
    const pool = [];
    if (upper) pool.push(...UPPER);
    if (lower) pool.push(...LOWER);
    if (num) pool.push(...NUMBERS);
    if (sym) pool.push(...SYMBOLS);
    if (pool.length === 0) return '';

    const required = [];
    if (upper) required.push(randomCharFrom(UPPER));
    if (lower) required.push(randomCharFrom(LOWER));
    if (num) required.push(randomCharFrom(NUMBERS));
    if (sym) required.push(randomCharFrom(SYMBOLS));

    const targetLen = Math.max(length, required.length);
    const chars = [...required];
    while (chars.length < targetLen) {
      chars.push(pool[Math.floor(Math.random() * pool.length)]);
    }
    return shuffleInPlace(chars).join('');
  }

  function strengthVariant(password, poolSize) {
    if (!password || poolSize < 2) {
      return { text: '—', variant: 'empty' };
    }
    const len = password.length;
    const entropy = len * Math.log2(Math.max(2, poolSize));
    if (entropy >= 75) return { text: 'Very strong', variant: 'very-strong' };
    if (entropy >= 55) return { text: 'Strong', variant: 'strong' };
    if (entropy >= 38) return { text: 'Fair', variant: 'fair' };
    return { text: 'Weak', variant: 'weak' };
  }

  function updateSliderFill() {
    const min = parseInt(passwordLengthSlider.min, 10);
    const max = parseInt(passwordLengthSlider.max, 10);
    const val = parseInt(passwordLengthSlider.value, 10);
    const pct = ((val - min) / (max - min)) * 100;
    const wrap = passwordLengthSlider.closest('.password-range-wrap');
    if (wrap) wrap.style.setProperty('--slider-pct', `${pct}%`);
    passwordLengthSlider.setAttribute('aria-valuenow', String(val));
    if (passwordLengthValue) passwordLengthValue.textContent = String(val);
  }

  function getOptions() {
    return {
      upper: pwdUpper.checked,
      lower: pwdLower.checked,
      num: pwdNumbers.checked,
      sym: pwdSymbols.checked
    };
  }

  function ensureOneCharset() {
    const o = getOptions();
    if (o.upper || o.lower || o.num || o.sym) return;
    pwdLower.checked = true;
    if (typeof showNotification === 'function') {
      showNotification('Character sets', 'At least one character set must be selected.', 'info', 2000);
    }
  }

  function refresh() {
    ensureOneCharset();
    const o = getOptions();
    const len = parseInt(passwordLengthSlider.value, 10);
    const poolSize = getPoolSize(o.upper, o.lower, o.num, o.sym);
    const pwd = generatePassword(len, o.upper, o.lower, o.num, o.sym);
    generatedPassword.value = pwd;
    const s = strengthVariant(pwd, poolSize);
    passwordStrengthBadge.textContent = s.text;
    passwordStrengthBadge.setAttribute('data-variant', s.variant);
  }

  updateSliderFill();
  refresh();

  passwordLengthSlider.addEventListener('input', () => {
    updateSliderFill();
    refresh();
  });

  function stepLength(delta) {
    const min = parseInt(passwordLengthSlider.min, 10);
    const max = parseInt(passwordLengthSlider.max, 10);
    let v = parseInt(passwordLengthSlider.value, 10) + delta;
    v = Math.min(max, Math.max(min, v));
    passwordLengthSlider.value = String(v);
    updateSliderFill();
    refresh();
  }

  if (passwordLengthMinus) passwordLengthMinus.addEventListener('click', () => stepLength(-1));
  if (passwordLengthPlus) passwordLengthPlus.addEventListener('click', () => stepLength(1));

  [pwdUpper, pwdLower, pwdNumbers, pwdSymbols].forEach((el) => {
    el.addEventListener('change', () => {
      ensureOneCharset();
      refresh();
    });
  });

  if (regeneratePasswordBtn) {
    regeneratePasswordBtn.addEventListener('click', () => refresh());
  }

  if (copyPasswordBtn) {
    copyPasswordBtn.addEventListener('click', async () => {
      const text = generatedPassword.value;
      if (!text) {
        if (typeof showNotification === 'function') {
          showNotification('Nothing to copy', 'Generate a password first.', 'warning', 2000);
        }
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        const original = copyPasswordBtn.textContent;
        copyPasswordBtn.textContent = 'Copied!';
        if (typeof showNotification === 'function') {
          showNotification('Copied', 'Password copied to clipboard', 'success', 2000);
        }
        setTimeout(() => {
          copyPasswordBtn.textContent = original;
        }, 1500);
      } catch (e) {
        if (typeof showNotification === 'function') {
          showNotification('Copy failed', e.message || 'Could not copy', 'error');
        }
      }
    });
  }
})();
