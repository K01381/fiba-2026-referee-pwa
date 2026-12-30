/** 本地账号体系：手机号验证码 / 密码 / 微信号注册登录，随机账号生成（仅存本机） */

const USERS_KEY = 'fiba2026:accounts';
const SESSION_KEY = 'fiba2026:user';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

function cryptoRand(max) {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % max;
}

export function randomAccount(length = 10) {
  const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const DIGIT = '0123456789';
  const chars = [UPPER[cryptoRand(26)], LOWER[cryptoRand(26)], DIGIT[cryptoRand(10)]];
  while (chars.length < length) chars.push(ALPHABET[cryptoRand(ALPHABET.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = cryptoRand(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export function randomPhoneCode() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

export function validPhone(phone) {
  return /^1[3-9]\d{9}$/.test(phone);
}

export function validWechat(id) {
  return /^[a-zA-Z][-_a-zA-Z0-9]{5,19}$/.test(id);
}

export function getAccounts() {
  try { return JSON.parse(localStorage.getItem(USERS_KEY) || '[]'); } catch { return []; }
}
function saveAccounts(list) {
  localStorage.setItem(USERS_KEY, JSON.stringify(list));
}
export function getSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}
export function setSession(user) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
}
export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
}
export function clearAllAuth() {
  clearSession();
  localStorage.removeItem(USERS_KEY);
}

async function hashPassword(password, salt) {
  if (!crypto.subtle) throw new Error('当前环境不支持密码加密，请使用 HTTPS 或 localhost 访问');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function findByPhone(phone) {
  return getAccounts().find(u => u.phone === phone);
}
export function findByWechat(id) {
  return getAccounts().find(u => u.wechatId.toLowerCase() === id.toLowerCase());
}
export async function verifyPassword(user, password) {
  if (!user?.passwordHash || !user.salt) return false;
  return (await hashPassword(password, user.salt)) === user.passwordHash;
}

export async function registerAccount({ mode, phone, wechatId, password, name, avatar, avatarData }) {
  const accounts = getAccounts();
  if (mode === 'wechat') {
    if (!validWechat(wechatId)) throw new Error('微信号格式不正确（6–20 位，字母开头，可含字母/数字/_/-）');
    if (findByWechat(wechatId)) throw new Error('该微信号已注册，请直接登录');
  } else {
    if (!validPhone(phone)) throw new Error('请输入正确的 11 位手机号');
    if (findByPhone(phone)) throw new Error('该手机号已注册，请直接登录');
    if (mode === 'password' && (!password || password.length < 6)) throw new Error('密码至少 6 位');
  }
  let salt = '', passwordHash = '';
  if (mode === 'password') {
    salt = randomAccount(16);
    passwordHash = await hashPassword(password, salt);
  }
  let account = randomAccount();
  while (accounts.some(u => u.account === account)) account = randomAccount();
  const user = {
    id: 'u_' + Date.now() + '_' + randomAccount(6),
    account,
    phone: mode === 'wechat' ? '' : phone,
    wechatId: mode === 'wechat' ? wechatId : '',
    salt, passwordHash,
    name, avatar, avatarData: avatarData || '',
    createdAt: Date.now(),
  };
  accounts.push(user);
  saveAccounts(accounts);
  setSession(user);
  return user;
}

export function loginByPhoneOtp(phone, code, otp) {
  if (!validPhone(phone)) throw new Error('请输入正确的 11 位手机号');
  if (!otp || otp.phone !== phone || otp.code !== code || Date.now() > otp.expiresAt) {
    throw new Error('验证码无效或已过期，请重新获取');
  }
  const u = findByPhone(phone);
  if (!u) throw new Error('该手机号未注册，请切换到「注册」');
  setSession(u);
  return u;
}

export async function loginByPhonePassword(phone, password) {
  if (!validPhone(phone)) throw new Error('请输入正确的 11 位手机号');
  const u = findByPhone(phone);
  if (!u) throw new Error('该手机号未注册，请切换到「注册」');
  if (!(await verifyPassword(u, password))) throw new Error('手机号或密码不正确');
  setSession(u);
  return u;
}

export function loginByWechat(wechatId) {
  if (!validWechat(wechatId)) throw new Error('微信号格式不正确（6–20 位，字母开头）');
  const u = findByWechat(wechatId);
  if (!u) throw new Error('该微信号未注册，请切换到「注册」');
  setSession(u);
  return u;
}

export function updateProfile(patch) {
  const cur = getSession();
  if (!cur) return null;
  const accounts = getAccounts();
  const idx = accounts.findIndex(u => u.id === cur.id);
  if (idx < 0) return null;
  const updated = { ...accounts[idx], ...patch };
  accounts[idx] = updated;
  saveAccounts(accounts);
  setSession(updated);
  return updated;
}

export function maskPhone(phone) {
  return phone ? phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : '';
}
