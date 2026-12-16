const { execFileSync } = require('node:child_process');
const path = require('node:path');

if (process.platform === 'win32') {
  const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  execFileSync(compiler, ['/nologo', '/optimize+', '/platform:anycpu', '/out:ink.exe', 'ink.cs'],
    { cwd: __dirname, stdio: 'inherit', windowsHide: true });
}
