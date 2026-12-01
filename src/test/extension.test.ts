import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { formatCommand, groupByType, parseNames, runKubectl, validateNamespaceName } from '../kubectl';

// node itself stands in for kubectl: it is always installed and behaves the same on every OS
const node = process.execPath;

suite('runKubectl', () => {
    test('passes KUBECONFIG through the environment', async () => {
        const result = await runKubectl(['-e', 'process.stdout.write(process.env.KUBECONFIG ?? "")'],
            { kubectlPath: node, kubeconfig: '/home/me/.kube/dev.config' });
        assert.strictEqual(result.code, 0);
        assert.strictEqual(result.stdout, '/home/me/.kube/dev.config');
    });

    test('does not set KUBECONFIG when none is selected', async () => {
        const saved = process.env.KUBECONFIG;
        delete process.env.KUBECONFIG;
        try {
            const result = await runKubectl(['-e', 'process.stdout.write(String(process.env.KUBECONFIG))'],
                { kubectlPath: node });
            assert.strictEqual(result.stdout, 'undefined');
        } finally {
            if (saved !== undefined) {
                process.env.KUBECONFIG = saved;
            }
        }
    });

    test('passes arguments without a shell', async () => {
        const tricky = 'a & echo b; c | "d" $(e) `f`';
        const result = await runKubectl(['-e', 'process.stdout.write(process.argv[1])', tricky], { kubectlPath: node });
        assert.strictEqual(result.stdout, tricky);
    });

    test('returns the exit code and stderr on failure', async () => {
        const result = await runKubectl(['-e', 'process.stderr.write("boom"); process.exit(3)'], { kubectlPath: node });
        assert.strictEqual(result.code, 3);
        assert.strictEqual(result.stderr, 'boom');
        assert.strictEqual(result.spawnError, undefined);
    });

    test('reports a missing kubectl', async () => {
        const result = await runKubectl(['version'], { kubectlPath: 'kubectl-that-does-not-exist' });
        assert.strictEqual(result.code, -1);
        assert.match(result.spawnError ?? '', /not found/);
    });
});

suite('output parsing', () => {
    test('parseNames strips the type prefix', () => {
        assert.deepStrictEqual(parseNames('namespace/default\r\nnamespace/web\n\n'), ['default', 'web']);
        assert.deepStrictEqual(parseNames('kind-dev\nprod\n'), ['kind-dev', 'prod']);
    });

    test('groupByType groups and sorts by type', () => {
        const groups = groupByType('pod/b\ndeployment.apps/web\npod/a\nerror: something\n');
        assert.deepStrictEqual([...groups.keys()], ['deployment.apps', 'pod']);
        assert.deepStrictEqual(groups.get('pod'), ['pod/b', 'pod/a']);
    });

    test('formatCommand quotes only where needed', () => {
        assert.strictEqual(formatCommand(['get', 'pods', '-A']), 'kubectl get pods -A');
        assert.strictEqual(formatCommand(['apply', '-f', 'C:\\my dir\\a.yaml'], '/k/config'),
            'KUBECONFIG=/k/config kubectl apply -f "C:\\my dir\\a.yaml"');
    });

    test('validateNamespaceName', () => {
        assert.strictEqual(validateNamespaceName('my-app-1'), undefined);
        assert.ok(validateNamespaceName('My_App'));
        assert.ok(validateNamespaceName('-x'));
        assert.ok(validateNamespaceName('a; rm -rf /'));
        assert.ok(validateNamespaceName('a'.repeat(64)));
    });
});

suite('extension', () => {
    test('registers every command declared in package.json', async () => {
        const extension = vscode.extensions.getExtension('ZlatkoBratkovic.k8s-helpers-ext');
        assert.ok(extension, 'extension not found');
        await extension.activate();

        const pkg = JSON.parse(fs.readFileSync(path.join(extension.extensionPath, 'package.json'), 'utf8'));
        const declared: string[] = pkg.contributes.commands.map((c: { command: string }) => c.command);
        const registered = new Set(await vscode.commands.getCommands(true));
        const missing = declared.filter(command => !registered.has(command));
        assert.deepStrictEqual(missing, []);
    });
});
