'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { inspect, readApk, BadFile } = require('./android-apk');

const PACKAGE_ID = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
const DEFAULT_API = 30;
const HOST_ABI = process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64';
const DEFAULT_ABIS = HOST_ABI === 'x86_64'
  ? ['x86_64', 'x86', 'arm64-v8a', 'armeabi-v7a', 'armeabi']
  : ['arm64-v8a', 'armeabi-v7a', 'armeabi'];
const DEFAULT_TIMEOUT = 20000;
const INPUT_TYPES = new Set(['touch', 'scroll', 'key', 'text', 'paste', 'copy', 'back', 'app', 'refresh', 'resize']);
const DEFAULT_IDLE_MS = 10 * 60 * 1000;
const INSTALL_MESSAGES = {
  INSTALL_FAILED_NO_MATCHING_ABIS: 'Bu ilova ushbu kompyuterdagi Android protsessoriga mos emas.',
  INSTALL_FAILED_OLDER_SDK: 'Bu ilova yangiroq Android tizimini talab qiladi, shuning uchun o‘rnatilmadi.',
  INSTALL_FAILED_MISSING_SPLIT: 'Bu APK to‘liq emas. Ilovaning bitta faylli (universal) APK yoki to‘liq to‘plamini tanlang.',
  INSTALL_FAILED_UPDATE_INCOMPATIBLE: 'Bu ilovaning boshqa imzoli nusxasi o‘rnatilgan. Avval eskisini o‘chiring.',
  INSTALL_FAILED_VERSION_DOWNGRADE: 'Yangiroq nusxasi allaqachon o‘rnatilgan.',
  INSTALL_FAILED_INSUFFICIENT_STORAGE: 'Joy yetmayapti. Keraksiz ilovani o‘chiring.',
  INSTALL_FAILED_DUPLICATE_PERMISSION: 'Ilova ruxsatlari to‘qnashdi. Avval eskisini o‘chirib, qayta urinib ko‘ring.',
  INSTALL_FAILED_CONFLICTING_PROVIDER: 'Boshqa ilova bilan ma’lumot yetkazuvchi to‘qnashdi. Avval eskisini o‘chiring.',
  INSTALL_FAILED_USER_RESTRICTED: 'O‘rnatish tizim tomonidan cheklandi.',
  INCOMPATIBLE_APK: 'Bu ilova ushbu Android tizimiga mos emas.',
  DAMAGED_APK: 'Fayl buzilgan yoki APK emas.',
};
function installErrorMessage(code) {
  return INSTALL_MESSAGES[code] || 'APK o‘tqazilmadi. Fayl, imzo, Android versiyasi yoki joy yetarli ekanini tekshiring.';
}

class AndroidError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AndroidError';
    this.code = code;
    this.details = details;
  }
}

function existing(file) { try { return fs.statSync(file).isFile(); } catch { return false; } }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function cleanPackageList(output) {
  return [...new Set(String(output || '').split(/\r?\n/).map((line) => line.trim()).filter((line) => line.startsWith('package:')).map((line) => line.slice(8)).filter((pkg) => PACKAGE_ID.test(pkg)))];
}
function publicApkInfo(info) {
  if (!info) return null;
  return {
    pkg: info.pkg, label: info.label || info.pkg, version: info.version || '', code: info.code || 0,
    minSdk: info.minSdk || 1, abis: info.abis || [], native: !!info.native, starts: !!info.starts,
    needs: !!info.needs, permissions: [...new Set(info.permissions || [])], icon: info.icon || '',
    files: info.files || [], obb: info.obb || [], problem: info.problem || '',
    ...(Number.isFinite(info.size) ? { size: info.size } : {}),
  };
}
function readIni(file) {
  try {
    const result = {};
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const at = line.indexOf('=');
      if (at > 0) result[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    return result;
  } catch { return {}; }
}

class AndroidRuntimeService {
  constructor(options = {}) {
    const sdkCandidates = [
      options.sdkRoot, process.env.MAKHSUDOV_ANDROID_SDK, process.env.ANDROID_SDK_ROOT,
      // MakhsudovAndroid’dagi x86_64 AVD ARM tarjimoni bilan ishlaydigani preference qilinadi.
      'D:/MakhsudovAndroid/sdk', 'D:/android-dev/sdk',
    ].filter(Boolean);
    this.sdkRoot = sdkCandidates.find((root) => existing(path.join(root, 'platform-tools', 'adb.exe')) && existing(path.join(root, 'emulator', 'emulator.exe'))) || sdkCandidates[0] || '';
    this.adbPath = path.join(this.sdkRoot, 'platform-tools', 'adb.exe');
    this.emulatorPath = path.join(this.sdkRoot, 'emulator', 'emulator.exe');
    const defaultAvdHome = this.sdkRoot.toLowerCase().includes('makhsudovandroid') ? 'D:/MakhsudovAndroid/avd' : 'D:/android-dev/avd';
    this.avdHome = options.avdHome || process.env.ANDROID_AVD_HOME || defaultAvdHome;
    this.avdName = options.avdName || process.env.MAKHSUDOV_ANDROID_AVD || this.findAvd();
    this.adbPort = Number(options.adbPort || process.env.MAKHSUDOV_ADB_PORT || 5047);
    this.consolePort = Number(options.consolePort || process.env.MAKHSUDOV_EMULATOR_PORT || 5640);
    this.serial = `emulator-${this.consolePort}`;
    const unpackedServer = process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'app', 'apk', 'scrcpy-server') : '';
    this.serverPath = options.serverPath || (unpackedServer && existing(unpackedServer) ? unpackedServer : path.join(__dirname, 'apk', 'scrcpy-server'));
    this.logger = options.logger || (() => {});
    this.api = Number(options.api || process.env.MAKHSUDOV_ANDROID_API || DEFAULT_API);
    const configuredAbis = options.abis || (process.env.MAKHSUDOV_ANDROID_ABIS
      ? process.env.MAKHSUDOV_ANDROID_ABIS.split(',').filter(Boolean)
      : DEFAULT_ABIS);
    this.abis = [...configuredAbis];
    this.bootTimeout = Number(options.bootTimeout || 180000);
    this.sleep = options.sleep || sleep;
    this.adbRunner = options.adbRunner || null;
    this.adbSpawner = options.adbSpawner || null;
    this.emulatorSpawner = options.emulatorSpawner || null;
    this.emulatorProcess = null;
    this.emulatorExited = false;
    this.owned = false;
    this.startError = '';
    this.bootLog = '';
    this.startPromise = null;
    this.ready = false;
    this.starting = false;
    this.deviceInfo = null;
    this.stream = null;
    this.streamId = null;
    this.streamCounter = 0;
    this.appCache = new Map();
    this.tempRoot = path.join(os.tmpdir(), 'makhsudov-android');
    const idle = options.idleMs !== undefined ? Number(options.idleMs) : Number(process.env.MAKHSUDOV_ANDROID_IDLE_MS ?? DEFAULT_IDLE_MS);
    this.idleMs = Number.isFinite(idle) && idle >= 0 ? idle : DEFAULT_IDLE_MS;
    this.idleTimer = null;
    this.clipboardPending = null;
  }

  /** Bo‘sh turgan (o‘zi ochgan) emulatorni belgilangan vaqtdan keyin to‘xtatadi. */
  clearIdle() {
    if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; }
  }

  scheduleIdle() {
    this.clearIdle();
    if (!this.idleMs || !this.owned || !this.ready || this.starting || this.stream) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (!this.owned || !this.ready || this.starting || this.stream) return;
      this.logger('Android runtime bo‘sh turgani uchun to‘xtatildi');
      this.stop().catch(() => {});
    }, this.idleMs);
    this.idleTimer.unref?.();
  }

  /** Nusxalash so‘rovi javobini (yoki uzilishni) kutayotgan chaqiruvni yakunlaydi. */
  settleClipboard(text) {
    const pending = this.clipboardPending;
    if (!pending) return;
    this.clipboardPending = null;
    clearTimeout(pending.timer);
    pending.resolve(text);
  }

  findAvd() {
    try {
      const configs = fs.readdirSync(this.avdHome, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name.endsWith('.avd'))
        .map((entry) => ({ name: entry.name.slice(0, -4), config: readIni(path.join(this.avdHome, entry.name, 'config.ini')) }));
      const compatible = configs.find(({ config }) => {
        const abi = String(config['abi.type'] || config['hw.cpu.arch'] || '').toLowerCase();
        return HOST_ABI === 'x86_64' ? abi.includes('x86') : abi.includes('arm64');
      });
      return (compatible || configs[0])?.name || 'makhsudov-android';
    } catch { return 'makhsudov-android'; }
  }

  adbEnv() { return { ...process.env, ANDROID_ADB_SERVER_PORT: String(this.adbPort), ANDROID_SERIAL: this.serial, ANDROID_AVD_HOME: this.avdHome }; }
  runtimeProfile() { return { api: this.api, abis: [...this.abis] }; }

  runAdb(args, { timeout = DEFAULT_TIMEOUT, maxBuffer = 32 * 1024 * 1024 } = {}) {
    if (this.adbRunner) return Promise.resolve(this.adbRunner(args, { timeout, maxBuffer }));
    return new Promise((resolve, reject) => {
      execFile(this.adbPath, ['-P', String(this.adbPort), ...args], {
        env: this.adbEnv(), windowsHide: true, timeout, maxBuffer,
      }, (error, stdout, stderr) => {
        if (error) {
          const wrapped = new AndroidError('ADB_ERROR', String(stderr || error.message || 'ADB amali bajarilmadi').slice(0, 1200), { cause: error });
          wrapped.stdout = stdout; wrapped.stderr = stderr; reject(wrapped);
        } else resolve(String(stdout || ''));
      });
    });
  }

  spawnAdb(args) {
    if (this.adbSpawner) return this.adbSpawner(args);
    return spawn(this.adbPath, ['-P', String(this.adbPort), ...args], {
      env: this.adbEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  async status() {
    const ready = this.ready && await this.deviceReady();
    if (!ready) this.ready = false;
    return {
      ok: true, status: ready ? 'ready' : this.starting ? 'starting' : 'stopped',
      ready, serial: this.serial, avd: this.avdName, sdkRoot: this.sdkRoot,
      adbPort: this.adbPort, api: this.api, abis: [...this.abis], managed: !!this.emulatorProcess,
      device: this.deviceInfo,
    };
  }

  async startAdbServer() {
    if (!existing(this.adbPath) && !this.adbRunner) throw new AndroidError('SDK_NOT_FOUND', 'Android SDK/ADB topilmadi. Avval Android runtime’ni sozlang.');
    await this.runAdb(['start-server'], { timeout: 15000 });
  }

  async deviceReady() {
    try {
      const result = await this.runAdb(['-s', this.serial, 'shell', 'getprop', 'sys.boot_completed'], { timeout: 5000 });
      return String(result).trim() === '1';
    } catch { return false; }
  }

  async refreshDeviceInfo() {
    const prop = async (name) => String(await this.runAdb(['-s', this.serial, 'shell', 'getprop', name], { timeout: 5000 })).trim();
    const [sdk, abiList, bridge] = await Promise.all([
      prop('ro.build.version.sdk'), prop('ro.product.cpu.abilist'), prop('ro.dalvik.vm.native.bridge'),
    ]);
    const abis = abiList.split(',').map((value) => value.trim()).filter(Boolean);
    if (abis.length) this.abis = abis;
    this.api = Number(sdk) || this.api;
    this.deviceInfo = { api: this.api, abis: [...this.abis], nativeBridge: bridge || '' };
    return this.deviceInfo;
  }

  async ensureStarted() {
    if (this.ready && await this.deviceReady()) {
      if (!this.deviceInfo) await this.refreshDeviceInfo().catch(() => {});
      this.scheduleIdle();
      return this.serial;
    }
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startInternal();
    try { return await this.startPromise; } finally { this.startPromise = null; }
  }

  async startInternal() {
    if (!existing(this.emulatorPath) && !this.emulatorSpawner) throw new AndroidError('SDK_NOT_FOUND', 'Android Emulator topilmadi. Avval Android runtime’ni sozlang.');
    this.clearIdle();
    this.starting = true;
    this.startError = '';
    this.bootLog = '';
    this.emulatorExited = false;
    try {
      await this.startAdbServer();
      if (!await this.deviceReady()) {
        const args = [
          '-avd', this.avdName, '-port', String(this.consolePort), '-no-window', '-no-audio',
          '-no-boot-anim', '-no-snapshot', '-gpu', 'host', '-memory', '2048', '-cores', '4',
        ];
        this.logger(`Android runtime ishga tushirilmoqda: ${this.avdName}`);
        const child = this.emulatorSpawner ? this.emulatorSpawner(args) : spawn(this.emulatorPath, args, {
          env: this.adbEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
        });
        this.emulatorProcess = child;
        this.owned = true;
        child.stdout?.on('data', () => {});
        child.stderr?.on('data', (data) => {
          const line = String(data).trim().slice(0, 500);
          if (!line) return;
          this.bootLog = `${this.bootLog}\n${line}`.slice(-6000);
          this.logger(line);
        });
        child.on('error', (error) => {
          this.startError = String(error.message || error).slice(0, 1000);
          this.emulatorExited = true;
        });
        child.on('exit', (code, signal) => {
          this.emulatorExited = true;
          this.ready = false;
          this.starting = false;
          this.owned = false;
          this.clearIdle();
          if (this.emulatorProcess === child) this.emulatorProcess = null;
          if (!this.startError) this.startError = `Emulator chiqish kodi: ${code ?? signal ?? 'noma’lum'}`;
        });
      }
      const deadline = Date.now() + this.bootTimeout;
      while (Date.now() < deadline) {
        if (await this.deviceReady()) {
          this.ready = true;
          this.starting = false;
          await this.refreshDeviceInfo().catch(() => {});
          this.scheduleIdle();
          this.logger('Android runtime tayyor');
          return this.serial;
        }
        if (this.startError || this.emulatorExited) break;
        await this.sleep(2000);
      }
      this.starting = false;
      const detail = this.startError || this.bootLog.trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 1000);
      throw new AndroidError(this.startError ? 'EMULATOR_ERROR' : 'BOOT_TIMEOUT', `Android runtime ishga tushmadi.${detail ? ` ${detail}` : ''}`, { log: this.bootLog });
    } catch (error) {
      this.starting = false;
      this.ready = false;
      this.clearIdle();
      // Yuklanish muvaffaqiyatsiz bo‘lsa, o‘zimiz ochgan emulator jarayoni ortda qolmasin.
      const child = this.emulatorProcess;
      const owned = !!child && this.owned;
      this.emulatorProcess = null;
      this.owned = false;
      this.settleClipboard(null);
      if (owned && child && child.exitCode === null) { try { child.kill(); } catch { /* already exited */ } }
      if (error instanceof AndroidError) throw error;
      throw new AndroidError('ANDROID_START_FAILED', String(error.message || error).slice(0, 1200), { cause: error });
    }
  }

  async stop() {
    await this.closeStream();
    this.ready = false;
    this.starting = false;
    const child = this.emulatorProcess;
    const owned = !!child && this.owned;
    this.emulatorProcess = null;
    this.owned = false;
    if (!owned || child.exitCode !== null) return { ok: true, stopped: false };
    try { await this.runAdb(['-s', this.serial, 'shell', 'reboot', '-p'], { timeout: 5000 }); } catch { /* force stop below */ }
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      this.sleep(5000),
    ]);
    if (child.exitCode === null) { try { child.kill(); } catch { /* already stopped */ } }
    return { ok: true, stopped: true };
  }

  async resolveActivity(pkg) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    const output = await this.runAdb(['-s', this.serial, 'shell', 'cmd', 'package', 'resolve-activity', '--brief', pkg]);
    for (const line of String(output).split(/\r?\n/)) {
      const value = line.trim();
      const match = /^([\w.]+)\/([\w.$]+)$/.exec(value);
      if (match && match[1] === pkg) return `${match[1]}/${match[2]}`;
    }
    return '';
  }

  async launch(pkg) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    await this.ensureStarted();
    const component = await this.resolveActivity(pkg);
    if (component) await this.runAdb(['-s', this.serial, 'shell', 'am', 'start', '-W', '-n', component], { timeout: 30000 });
    else await this.runAdb(['-s', this.serial, 'shell', 'monkey', '-p', pkg, '-c', 'android.intent.category.LAUNCHER', '1'], { timeout: 30000 });
    this.appCache.set(pkg, { ...(this.appCache.get(pkg) || {}), pkg, label: this.appCache.get(pkg)?.label || pkg, installed: true });
    return { ok: true, pkg, component: component || null };
  }

  async forceStop(pkg) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    await this.ensureStarted();
    await this.runAdb(['-s', this.serial, 'shell', 'am', 'force-stop', pkg]);
    return { ok: true };
  }

  async openAppStream(pkg, callbacks = {}) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    await this.ensureStarted();
    await this.closeStream();
    const id = String(++this.streamCounter);
    this.streamId = id;
    let opened = null;
    try {
      const { openStream } = require('./android-stream');
      const adb = {
        run: (args) => this.runAdb(['-s', this.serial, ...args]),
        spawn: (args) => this.spawnAdb(['-s', this.serial, ...args]),
      };
      opened = await openStream({
        adb, server: this.serverPath, pkg,
        width: callbacks.width || 720, height: callbacks.height || 1280, dpi: callbacks.dpi || 320,
        fps: callbacks.fps || 30, bitRate: callbacks.bitRate || 4000000,
        onSize: (w, h) => callbacks.onSize?.(w, h, id),
        onPacket: (packet) => callbacks.onPacket?.(packet, id),
        onClip: (text) => callbacks.onClip?.(text, id),
        onEnd: (reason) => {
          if (this.streamId === id) { this.stream = null; this.streamId = null; }
          callbacks.onEnd?.(reason, id);
        },
        log: this.logger,
      });
      if (opened.closed) throw new AndroidError('STREAM_CLOSED', 'Android ekran oqimi ochilgandan keyin yopildi.');
      opened.id = id;
      this.stream = opened;
      // scrcpy’ning app buyrug‘i ilovani aynan virtual display’da ochadi;
      // alohida am start duplicates va asosiy ekranga chiqarish riskini tug‘diradi.
      return opened;
    } catch (error) {
      if (opened) { try { opened.close(); } catch { /* already closed */ } }
      if (this.streamId === id) { this.stream = null; this.streamId = null; }
      if (error instanceof AndroidError) throw error;
      throw new AndroidError('STREAM_FAILED', String(error.message || error).slice(0, 1200), { cause: error });
    }
  }

  async input(message) {
    if (!message || typeof message !== 'object' || Array.isArray(message) || !INPUT_TYPES.has(message.type)) {
      throw new AndroidError('INVALID_INPUT', 'Input ma’lumoti noto‘g‘ri.');
    }
    if (!this.stream || this.stream.closed) return { ok: false, error: 'Ilova oynasi ochilmagan.' };
    try { return { ok: this.stream.send(message) }; }
    catch (error) { throw new AndroidError('INPUT_FAILED', String(error.message || error).slice(0, 800), { cause: error }); }
  }

  async back() { return this.input({ type: 'back' }); }
  async closeStream() {
    const stream = this.stream;
    this.stream = null;
    this.streamId = null;
    if (stream) { try { stream.close(); } catch { /* already closed */ } }
    return { ok: true };
  }

  async listApps({ details = true } = {}) {
    await this.ensureStarted();
    const output = await this.runAdb(['-s', this.serial, 'shell', 'pm', 'list', 'packages', '-3'], { maxBuffer: 8 * 1024 * 1024 });
    const packages = cleanPackageList(output).slice(0, 500);
    const result = [];
    let cursor = 0;
    let detailCount = 0;
    const worker = async () => {
      while (cursor < packages.length) {
        const pkg = packages[cursor++];
        const cached = this.appCache.get(pkg);
        if (cached?.details) { result.push(cached); continue; }
        const withDetails = details && detailCount < 12;
        if (withDetails) detailCount++;
        if (!withDetails) { result.push({ pkg, label: pkg, icon: '', installed: true, detailsPending: true }); continue; }
        try { result.push(await this.loadAppDetails(pkg)); }
        catch { result.push({ pkg, label: cached?.label || pkg, icon: cached?.icon || '', installed: true, detailsPending: true }); }
      }
    };
    await Promise.all([worker(), worker()]);
    result.sort((a, b) => String(a.label || a.pkg).localeCompare(String(b.label || b.pkg), 'uz'));
    return result;
  }

  async loadAppDetails(pkg) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    const cached = this.appCache.get(pkg);
    if (cached?.details) return cached;
    await this.ensureStarted();
    const paths = await this.runAdb(['-s', this.serial, 'shell', 'pm', 'path', pkg]);
    const remote = String(paths).split(/\r?\n/).map((line) => line.trim().replace(/^package:/, '')).find((line) => line.endsWith('.apk'));
    if (!remote) throw new AndroidError('APP_NOT_FOUND', 'Ilova APK yo‘li topilmadi.');
    fs.mkdirSync(this.tempRoot, { recursive: true });
    const local = path.join(this.tempRoot, `${pkg.replace(/[^\w.]/g, '_')}-${Date.now()}.apk`);
    try {
      await this.runAdb(['-s', this.serial, 'pull', remote, local], { timeout: 120000, maxBuffer: 1024 * 1024 });
      const info = await readApk(local);
      const value = { ...publicApkInfo(info), installed: true, details: true, detailsPending: false };
      this.appCache.set(pkg, value);
      return value;
    } finally { try { fs.unlinkSync(local); } catch { /* already removed */ } }
  }

  validateApk(filePath) {
    if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new AndroidError('INVALID_PATH', 'Faqat to‘liq lokal fayl yo‘li ruxsat etiladi.');
    if (!/\.(apk|apks|xapk|apkm)$/i.test(filePath)) throw new AndroidError('INVALID_EXTENSION', 'APK yoki split paket fayli tanlang.');
    let stat; try { stat = fs.lstatSync(filePath); } catch { throw new AndroidError('FILE_NOT_FOUND', 'Fayl topilmadi.'); }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0) throw new AndroidError('UNSAFE_FILE', 'Fayl oddiy regular fayl bo‘lishi kerak.');
    return stat;
  }

  async inspectApk(filePath) {
    this.validateApk(filePath);
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-apk-'));
    const profile = this.runtimeProfile();
    try {
      const info = await inspect(filePath, work, profile);
      return { ...publicApkInfo(info), size: fs.statSync(filePath).size, runtime: profile };
    } catch (error) {
      if (error instanceof BadFile) throw new AndroidError('DAMAGED_APK', 'Fayl buzilgan yoki Android ilovasi emas.');
      throw error;
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  }

  async installApk(filePath, { confirm = async () => false } = {}) {
    this.validateApk(filePath);
    await this.ensureStarted();
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'makhsudov-android-install-'));
    const profile = this.runtimeProfile();
    try {
      const single = await inspect(filePath, work, profile);
      const size = fs.statSync(filePath).size;
      if (single.problem) throw new AndroidError('INCOMPATIBLE_APK', single.problem);
      const info = { ...publicApkInfo(single), size };
      if (!await confirm(info)) return { ok: false, canceled: true };
      const files = single.files?.length ? single.files : [filePath];
      const args = files.length === 1 ? ['install', '-r', files[0]] : ['install-multiple', '-r', ...files];
      await this.runAdb(['-s', this.serial, ...args], { timeout: 300000, maxBuffer: 4 * 1024 * 1024 });
      for (const obb of single.obb || []) {
        const remote = `/sdcard/Android/obb/${single.pkg}/${obb.name}`;
        await this.runAdb(['-s', this.serial, 'shell', 'mkdir', '-p', path.posix.dirname(remote)]);
        await this.runAdb(['-s', this.serial, 'push', obb.from, remote], { timeout: 120000 });
      }
      const paths = await this.runAdb(['-s', this.serial, 'shell', 'pm', 'path', single.pkg]);
      if (!String(paths).includes('package:')) throw new AndroidError('INSTALL_VERIFY_FAILED', 'Ilova o‘rnatilgandan keyin paket topilmadi.');
      const value = { ...info, installed: true, details: true, detailsPending: false };
      this.appCache.set(single.pkg, value);
      return { ok: true, pkg: single.pkg, app: value };
    } catch (error) {
      if (error instanceof BadFile) throw new AndroidError('DAMAGED_APK', 'Fayl buzilgan yoki Android ilovasi emas.');
      if (error instanceof AndroidError && error.code !== 'ADB_ERROR') throw error;
      const text = String(error.stderr || error.message || '');
      const code = /INSTALL_FAILED_(?:OLDER_SDK|NO_MATCHING_ABIS|UPDATE_INCOMPATIBLE|VERSION_DOWNGRADE|INSUFFICIENT_STORAGE|MISSING_SPLIT)/.exec(text)?.[0] || 'INSTALL_FAILED';
      throw new AndroidError(code, 'APK o‘tqazilmadi. Fayl, imzo, Android versiyasi yoki joy yetarli ekanini tekshiring.', { cause: error });
    } finally { fs.rmSync(work, { recursive: true, force: true }); }
  }

  async uninstall(pkg, { confirm = async () => false } = {}) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    await this.ensureStarted();
    if (!await confirm(pkg)) return { ok: false, canceled: true };
    await this.runAdb(['-s', this.serial, 'uninstall', pkg], { timeout: 120000 });
    this.appCache.delete(pkg);
    return { ok: true };
  }

  async clearData(pkg, { confirm = async () => false } = {}) {
    if (!PACKAGE_ID.test(pkg)) throw new AndroidError('INVALID_PACKAGE', 'Paket nomi noto‘g‘ri.');
    await this.ensureStarted();
    if (!await confirm(pkg)) return { ok: false, canceled: true };
    await this.runAdb(['-s', this.serial, 'shell', 'pm', 'clear', pkg], { timeout: 120000 });
    return { ok: true };
  }
}

module.exports = { AndroidRuntimeService, AndroidError, PACKAGE_ID, DEFAULT_API, DEFAULT_ABIS, cleanPackageList, publicApkInfo };
