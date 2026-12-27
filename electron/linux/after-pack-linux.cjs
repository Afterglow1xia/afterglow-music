/** Linux 打包后：把 Electron 主程序改名为 afterglow-bin，并在原位置放上启动器脚本（处理沙箱回退）。 */

const fs = require('node:fs');
const path = require('node:path');

exports.installLinuxLauncher = function installLinuxLauncher(context) {
  if (context.electronPlatformName !== 'linux') return;
  const exeName = context.packager.executableName || 'afterglow';
  const exe = path.join(context.appOutDir, exeName);
  const bin = path.join(context.appOutDir, `${exeName}-bin`);
  const launcher = path.join(__dirname, 'afterglow-launcher.sh');
  if (!fs.existsSync(exe)) throw new Error(`Linux 打包目录里找不到 ${exe}`);
  // 重复打包时不要把启动器当成主程序。
  const head = fs.readFileSync(exe).subarray(0, 2).toString('latin1');
  if (head === '#!') {
    if (!fs.existsSync(bin)) throw new Error('启动器已存在但缺少主程序');
  } else {
    fs.renameSync(exe, bin);
  }
  let script = fs.readFileSync(launcher, 'utf8');
  if (exeName !== 'afterglow') script = script.replace(/afterglow-bin/g, `${exeName}-bin`);
  fs.writeFileSync(exe, script, { mode: 0o755 });
  fs.chmodSync(exe, 0o755);
  fs.chmodSync(bin, 0o755);
};
