import { defineConfig } from '@vscode/test-cli';

export default defineConfig({
	files: 'out/test/**/*.test.js',
	// test against the minimum supported version (engines.vscode) so the
	// extension keeps working in VSCodium and code-server, which lag behind VS Code
	version: '1.104.0',
});
