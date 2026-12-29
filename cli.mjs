#!/usr/bin/env node
import { createPackage } from '@electron/asar';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const version = '0.1.0-alpha.2';
const artifacts = {
  aar: '4ff55a0693c01930fc85c5819f21b096d9391612c45e9662958a441d100aa8bd',
  pom: 'fb17d42e246d08012bc38527a2614148796838a4e9db066ad0ea8989806fea7f',
};

async function checksum(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function downloadRuntime(repository) {
  const directory = path.join(repository, 'io/github/mrsurge/electromux-runtime-arm64', version);
  await mkdir(directory, { recursive: true });
  for (const [extension, digest] of Object.entries(artifacts)) {
    const name = `electromux-runtime-arm64-${version}.${extension}`;
    const file = path.join(directory, name);
    if (await checksum(file).catch(error => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    }) === digest) continue;

    const staging = await mkdtemp(path.join(directory, '.download-'));
    const candidate = path.join(staging, name);
    try {
      const response = await fetch(
        `https://github.com/mrsurge/electromux-2/releases/download/electromux-v${version}/${name}`,
        { signal: AbortSignal.timeout(300_000) },
      );
      if (!response.ok) throw new Error(`Downloading ${name} returned HTTP ${response.status}`);
      await pipeline(response.body, createWriteStream(candidate));
      if (await checksum(candidate) !== digest) throw new Error(`Checksum mismatch for ${name}`);
      await rename(candidate, file);
    } finally {
      await rm(staging, { recursive: true, force: true });
    }
  }
}

const devId = 'org.electromux.devshell';
const resources = 'files/node-runtime/resources';

function adb(args) {
  const result = spawnSync('adb', args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`adb failed (${result.status ?? result.signal})`);
}

async function deploy(source) {
  const app = path.resolve(source);
  JSON.parse(await readFile(path.join(app, "package.json"), "utf8"));
  const working = await mkdtemp(path.join(tmpdir(), 'electromux-deploy-'));
  const pending = `${resources}/.deploy-${randomUUID()}`;
  const runAs = ['exec-out', 'run-as', devId];
  try {
    const archive = path.join(working, 'app.asar');
    await createPackage(app, archive);
    adb([...runAs, 'mkdir', '-p', resources]);
    const writer = spawn('adb', ['shell', '-T', `run-as ${devId} sh -c 'cat > ${pending}'`],
      { stdio: ['pipe', 'inherit', 'inherit'] });
    const exit = new Promise((resolve, reject) => {
      writer.once('error', reject);
      writer.once('close', status => status === 0 ? resolve() : reject(new Error('ADB upload failed')));
    });
    await Promise.all([pipeline(createReadStream(archive), writer.stdin), exit]);
    const remote = spawnSync('adb', [...runAs, 'sha256sum', pending], { encoding: 'utf8' });
    if (remote.status !== 0 || remote.stdout.split(/\s/)[0] !== await checksum(archive)) {
      throw new Error('Staged archive checksum mismatch');
    }
    adb(['shell', 'am', 'force-stop', devId]);
    adb([...runAs, 'mv', '-f', pending, `${resources}/app.asar`]);
    adb(['shell', 'am', 'start', '-W', '-n', `${devId}/org.electromux.consumer.Launcher`]);
  } finally {
    spawnSync('adb', [...runAs, 'rm', '-f', pending]);
    await rm(working, { recursive: true, force: true });
  }
}

async function main() {
  const [command, source, destination, ...extra] = process.argv.slice(2);
  if (!command || command === '--help') {
    console.log('Usage: electromux build <staged-app> <output.apk>');
    console.log('       electromux dev-shell <output.apk>');
    console.log('       electromux dev <staged-app>');
    return;
  }
  if (command === 'dev' && source && !destination) return deploy(source);
  const devShell = command === 'dev-shell' && source && !destination;
  if (!devShell && (command !== 'build' || !source || !destination || extra.length)) {
    throw new Error('Run electromux --help for usage');
  }
  const app = path.resolve(source);
  const output = path.resolve(devShell ? source : destination);
  const manifest = devShell ? {
    version,
    electromux: { android: { applicationId: devId, label: 'Electromux Dev Shell' } },
  } : JSON.parse(await readFile(path.join(app, 'package.json'), 'utf8'));
  const { applicationId, label = manifest.productName ?? manifest.name, versionCode = 1,
    sharedUserId, icon, desktopScheme, runtimeHome, r8 = true,
    compressNativeLibraries = true, archiveOwnership = 'first-install' } =
    manifest.electromux?.android ?? {};
  if (typeof applicationId !== 'string' ||
      !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(applicationId)) {
    throw new Error('Set electromux.android.applicationId to a reverse-DNS Android package ID');
  }
  if (!Number.isInteger(versionCode) || versionCode < 1 || versionCode > 2100000000) {
    throw new Error('Set electromux.android.versionCode to a positive Android version code');
  }
  if (typeof label !== 'string' || !label.trim() || !/^[0-9A-Za-z.+-]+$/.test(manifest.version ?? '')) {
    throw new Error('Set an app label and a package.json version');
  }
  if (sharedUserId !== undefined &&
      (typeof sharedUserId !== 'string' ||
       !/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(sharedUserId))) {
    throw new Error('Set electromux.android.sharedUserId to a reverse-DNS Android shared UID');
  }
  const signingKeys = ['KEYSTORE', 'STORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD']
    .map(key => `ELECTROMUX_RELEASE_${key}`);
  const signing = !devShell && signingKeys.some(key => process.env[key]);
  if (signing && !signingKeys.every(key => process.env[key])) {
    throw new Error('Set all four ELECTROMUX_RELEASE_* signing variables');
  }
  if (sharedUserId && !signing) throw new Error('Shared UID requires explicit release signing');
  if (runtimeHome !== undefined && (typeof runtimeHome !== 'string' ||
      !/^\/[A-Za-z0-9._/-]+$/.test(runtimeHome))) {
    throw new Error('Set electromux.android.runtimeHome to an absolute Android directory path');
  }
  if (desktopScheme !== undefined && (typeof desktopScheme !== 'string' ||
      !/^[a-z][a-z0-9-]*-desktop$/.test(desktopScheme) ||
      /^(chrome|android)-/.test(desktopScheme))) {
    throw new Error('Set electromux.android.desktopScheme to a supported -desktop scheme');
  }
  if (icon !== undefined && (typeof icon !== 'string' || path.isAbsolute(icon) ||
      path.relative(app, path.resolve(app, icon)).split(path.sep)[0] === '..' ||
      path.extname(icon) !== '.png')) {
    throw new Error('Set electromux.android.icon to a staged relative PNG path');
  }
  const iconPath = icon === undefined ? undefined : path.resolve(app, icon);
  if (typeof r8 !== 'boolean' || typeof compressNativeLibraries !== 'boolean' ||
      !['first-install', 'apk'].includes(archiveOwnership)) {
    throw new Error('Invalid Android r8, compressNativeLibraries, or archiveOwnership setting');
  }
  const staging = process.env.ELECTROMUX_STAGING_DIR;
  if (staging) await mkdir(staging, { recursive: true });
  const working = await mkdtemp(path.join(path.resolve(staging || tmpdir()), 'electromux-build-'));
  if (staging) console.log(`Staging: ${working}`);
  try {
    const cache = process.env.ELECTROMUX_CACHE_DIR ??
      path.join(process.env.XDG_CACHE_HOME ?? path.join(homedir(), '.cache'), 'electromux');
    const repository = path.resolve(cache, 'maven');
    await downloadRuntime(repository);
    const project = path.join(working, 'project');
    const assets = path.join(working, 'assets');
    await cp(fileURLToPath(new URL('./template/', import.meta.url)), project, { recursive: true });
    const manifestPath = path.join(project, 'src/main/AndroidManifest.xml');
    const applicationPath = path.join(project, 'src/main/java/org/electromux/consumer/ShellApplication.java');
    if (!devShell) {
      const application = await readFile(applicationPath, 'utf8');
      await writeFile(applicationPath, application
        .replace('/* ELECTROMUX_HOME */ ""', JSON.stringify(runtimeHome ?? ''))
        .replace('/* ELECTROMUX_SCHEME */ ""', JSON.stringify(desktopScheme ?? '')));
    }
    let xml = await readFile(manifestPath, 'utf8');
    if (sharedUserId) xml = xml.replace('<manifest ', `<manifest android:sharedUserId="${sharedUserId}" `);
    if (iconPath) {
      const drawable = path.join(project, 'src/main/res/drawable-nodpi');
      await mkdir(drawable, { recursive: true });
      await cp(iconPath, path.join(drawable, 'electromux_launcher.png'));
      xml = xml.replace('<application ', '<application android:icon="@drawable/electromux_launcher" ');
    }
    await writeFile(manifestPath, xml);
    await mkdir(assets);
    if (devShell) {
      await writeFile(path.join(project, 'src/main/java/org/electromux/consumer/ShellApplication.java'),
        'package org.electromux.consumer;\npublic final class ShellApplication extends org.electromux.host.HostApplication {}\n');
    } else {
      await createPackage(app, path.join(assets, 'app.asar'));
      if (archiveOwnership === 'apk') {
        await writeFile(path.join(assets, 'app.asar.sha256'), await checksum(path.join(assets, 'app.asar')));
      }
    }
    const xmlLabel = JSON.stringify(label).replace(/[&<>']/g, character =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": "\\'" })[character]);
    await writeFile(path.join(project, 'src/main/res/values/strings.xml'),
      `<resources><string name="aar_consumer_label">${xmlLabel}</string></resources>\n`);
    const result = spawnSync(process.env.ELECTROMUX_GRADLE ?? 'gradle', [
      '-p', project, devShell ? 'assembleDebug' : 'assembleRelease',
      `-PelectromuxRepo=${repository}`, `-PelectromuxVersion=${version}`,
      `-PelectronAppAssets=${assets}`, `-PappId=${applicationId}`,
      `-PappVersion=${manifest.version}`, `-PappVersionCode=${versionCode}`,
      `-PelectromuxR8=${r8}`, `-PelectromuxCompressNative=${compressNativeLibraries}`,
    ], { stdio: 'inherit', env: signing ? {
      ...process.env, ELECTROMUX_RELEASE_KEYSTORE: path.resolve(process.env.ELECTROMUX_RELEASE_KEYSTORE),
    } : Object.fromEntries(Object.entries(process.env).filter(([key]) => !signingKeys.includes(key))) });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Gradle failed (${result.status ?? result.signal})`);
    await mkdir(path.dirname(output), { recursive: true });
    await cp(path.join(project, `build/outputs/apk/${devShell ? 'debug' : 'release'}/electromux-aar-consumer-${devShell ? 'debug' : 'release'}.apk`), output);
    console.log(output);
  } finally {
    if (!staging) await rm(working, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(`electromux: ${error.message}`);
  process.exitCode = 1;
});
