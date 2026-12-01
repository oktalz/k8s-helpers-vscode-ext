import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { formatCommand, groupByType, KubectlResult, parseNames, runKubectl, validateNamespaceName } from './kubectl';

const SECTION = 'k8s-helpers-ext';
const KUBE_DIR = path.join(os.homedir(), '.kube');
const HELPER_DIR = path.join(os.homedir(), '.k8s-helper');
// selected kubeconfig path; kept in this file (not in VS Code state) so existing setups keep working
const KUBECONFIG_FILE = path.join(HELPER_DIR, '.env');

// "getX" / "getXAll" / "getXAll-menu" command ids → kubectl resource
const GET_COMMANDS: [string, string][] = [
    ['Pods', 'pods'],
    ['Services', 'services'],
    ['Ingresses', 'ingresses'],
    ['Deployments', 'deployments'],
    ['StatefulSets', 'statefulsets'],
    ['DaemonSets', 'daemonsets'],
    ['ReplicaSets', 'replicasets'],
    ['Jobs', 'jobs'],
    ['CronJobs', 'cronjobs'],
    ['GatewayClasses', 'gatewayclasses'],
    ['Gateways', 'gateways'],
    ['HTTPRoutes', 'httproutes'],
    ['GRPCRoutes', 'grpcroutes'],
    ['TLSRoutes', 'tlsroutes'],
    ['TCPRoutes', 'tcproutes'],
    ['UDPRoutes', 'udproutes'],
];

class K8sContentProvider implements vscode.TextDocumentContentProvider {
    private _onDidChange = new vscode.EventEmitter<vscode.Uri>();
    readonly onDidChange = this._onDidChange.event;
    private _content = '';

    update(uri: vscode.Uri, content: string) {
        this._content = content;
        this._onDidChange.fire(uri);
    }

    provideTextDocumentContent(): string {
        return this._content;
    }
}

const k8sProvider = new K8sContentProvider();
let outputChannel: vscode.OutputChannel;
let statusBarItem: vscode.StatusBarItem;

// ---------- settings and kubeconfig ----------

function settings() {
    const config = vscode.workspace.getConfiguration(SECTION);
    return {
        outputType: config.get<string>('outputType', 'tab'),
        kubectlPath: config.get<string>('kubectlPath', 'kubectl') || 'kubectl',
        hiddenNamespaces: config.get<string[]>('hiddenNamespaces', []),
        showStatusBar: config.get<boolean>('showStatusBar', true),
    };
}

function readKubeconfig(): string {
    try {
        return fs.readFileSync(KUBECONFIG_FILE, 'utf-8').trim();
    } catch {
        return '';
    }
}

function saveKubeconfig(configPath: string) {
    fs.mkdirSync(HELPER_DIR, { recursive: true });
    fs.writeFileSync(KUBECONFIG_FILE, configPath);
}

/** kubeconfig files in ~/.kube: "config" and any "*.config" */
function listKubeconfigFiles(): string[] | undefined {
    if (!fs.existsSync(KUBE_DIR)) {
        vscode.window.showErrorMessage('No .kube directory found.');
        return undefined;
    }
    return fs.readdirSync(KUBE_DIR).filter(file => file === 'config' || file.endsWith('.config'));
}

// ---------- running kubectl and showing results ----------

function kubectl(args: string[], kubeconfig = readKubeconfig()): Promise<KubectlResult> {
    return runKubectl(args, { kubectlPath: settings().kubectlPath, kubeconfig });
}

function firstLine(text: string): string {
    return text.trim().split(/\r?\n/)[0] ?? '';
}

/** Shows an error for a failed kubectl call; points to the kubectlPath setting when kubectl did not start. */
async function reportFailure(result: KubectlResult, message: string) {
    if (result.spawnError) {
        const choice = await vscode.window.showErrorMessage(
            `${result.spawnError}. Install kubectl or set "${SECTION}.kubectlPath".`, 'Open Settings');
        if (choice) {
            vscode.commands.executeCommand('workbench.action.openSettings', `${SECTION}.kubectlPath`);
        }
        return;
    }
    const detail = firstLine(result.stderr);
    vscode.window.showErrorMessage(detail ? `${message}: ${detail}` : `${message}.`);
}

async function displayOutput(content: string) {
    const outputType = settings().outputType;
    if (outputType === 'newTab') {
        const document = await vscode.workspace.openTextDocument({ content, language: 'yaml' });
        await vscode.window.showTextDocument(document);
    } else if (outputType === 'tab') {
        const uri = vscode.Uri.parse('k8s-helpers:output.yaml');
        k8sProvider.update(uri, content);
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(document, { preview: false });
    } else {
        outputChannel.appendLine(content);
        outputChannel.appendLine('');
        outputChannel.show(true);
    }
}

interface RunOptions {
    /** show kubectl output when it succeeds (errors are always shown) */
    showOutput: boolean;
    /** show a "Successfully executed" notification */
    notify: boolean;
    /** kubectl diff: exit code 1 means "differences found", not an error */
    isDiff?: boolean;
}

async function runAndShow(args: string[], options: RunOptions) {
    const kubeconfig = readKubeconfig();
    const result = await kubectl(args, kubeconfig);
    const header = `# ${formatCommand(args, kubeconfig)}\n\n`;
    const label = `kubectl ${args[0]}`;

    if (result.spawnError) {
        await reportFailure(result, label);
        return;
    }
    if (options.isDiff && result.code === 1) {
        await displayOutput(`${header}# differences found\n\n${result.stdout}${result.stderr}`);
        vscode.window.showInformationMessage('kubectl diff found differences.');
        return;
    }
    if (result.code !== 0) {
        await displayOutput(`${header}# failed with exit code ${result.code}\n\n${result.stderr}${result.stdout}`);
        vscode.window.showErrorMessage(`Failed to execute ${label}. See output for details.`);
        return;
    }
    if (options.showOutput) {
        await displayOutput(`${header}${result.stderr}${result.stdout}`);
    }
    if (options.notify) {
        vscode.window.showInformationMessage(`Successfully executed ${label}.`);
    }
}

// ---------- commands ----------

function runManifestCommand(command: string, uri: vscode.Uri | undefined) {
    const filePath = uri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath;
    if (!filePath) {
        vscode.window.showErrorMessage('No file is open or selected.');
        return;
    }
    const args = [command, '-f', filePath];
    if (command === 'get') {
        args.push('-o', 'yaml');
    }
    const silent = command === 'apply' || command === 'delete';
    return runAndShow(args, { showOutput: !silent, notify: true, isDiff: command === 'diff' });
}

function runGetCommand(resource: string, allNamespaces: boolean) {
    const args = ['get', resource];
    if (allNamespaces) {
        args.push('-A');
    }
    return runAndShow(args, { showOutput: true, notify: true });
}

interface KubeContextItem extends vscode.QuickPickItem {
    configPath: string;
    context: string;
}

async function setContext() {
    const configs = listKubeconfigFiles();
    if (!configs) {
        return;
    }

    const perConfig = await Promise.all(configs.map(async config => {
        const configPath = path.join(KUBE_DIR, config);
        const result = await kubectl(['config', 'get-contexts', '-o', 'name'], configPath);
        if (result.spawnError) {
            await reportFailure(result, 'Failed to list contexts');
        }
        return result.code !== 0 ? [] : parseNames(result.stdout).map((context): KubeContextItem => ({
            label: `${config} - ${context}`,
            configPath,
            context,
        }));
    }));

    const selected = await vscode.window.showQuickPick(perConfig.flat(), { placeHolder: 'Select a context' });
    if (!selected) {
        return;
    }
    saveKubeconfig(selected.configPath);
    const result = await kubectl(['config', 'use-context', selected.context], selected.configPath);
    if (result.code !== 0) {
        await reportFailure(result, `Failed to set context to ${selected.context}`);
    } else {
        vscode.window.showInformationMessage(`Switched to context "${selected.context}" in ${path.basename(selected.configPath)}.`);
    }
    refreshStatusBar();
}

async function showCurrentContext() {
    const result = await kubectl(['config', 'current-context']);
    if (result.code !== 0) {
        await reportFailure(result, 'Failed to get current kubectl context');
        return;
    }
    vscode.window.showInformationMessage(`Current context: ${result.stdout.trim()}`);
}

async function showCurrentNamespace() {
    const result = await kubectl(['config', 'view', '--minify', '-o', 'jsonpath={..namespace}']);
    if (result.code !== 0) {
        await reportFailure(result, 'Failed to get current namespace');
        return;
    }
    vscode.window.showInformationMessage(`Current namespace: ${result.stdout.trim() || 'default'}`);
}

/** Namespaces of the cluster, without the ones hidden in settings. */
async function listNamespaces(): Promise<string[] | undefined> {
    const result = await kubectl(['get', 'namespaces', '-o', 'name']);
    if (result.code !== 0) {
        await reportFailure(result, 'Failed to get namespaces');
        return undefined;
    }
    const hidden = settings().hiddenNamespaces;
    return parseNames(result.stdout).filter(ns => !hidden.includes(ns));
}

async function switchNamespace(namespace: string): Promise<boolean> {
    const result = await kubectl(['config', 'set-context', '--current', `--namespace=${namespace}`]);
    refreshStatusBar();
    if (result.code !== 0) {
        await reportFailure(result, `Failed to set namespace to ${namespace}`);
        return false;
    }
    return true;
}

async function setNamespace() {
    const namespaces = await listNamespaces();
    if (!namespaces) {
        return;
    }
    const selected = await vscode.window.showQuickPick(namespaces, { placeHolder: 'Select a namespace to set' });
    if (selected && await switchNamespace(selected)) {
        vscode.window.showInformationMessage(`Namespace set to "${selected}".`);
    }
}

async function createNamespace() {
    const name = await vscode.window.showInputBox({
        prompt: 'Enter the name for the new namespace',
        validateInput: value => value ? validateNamespaceName(value) : undefined,
    });
    if (!name) {
        return;
    }
    const result = await kubectl(['create', 'namespace', name]);
    if (result.code !== 0) {
        await reportFailure(result, `Failed to create namespace "${name}"`);
        return;
    }
    if (await switchNamespace(name)) {
        vscode.window.showInformationMessage(`Namespace "${name}" created and set as current.`);
    }
}

async function setKubeconfig() {
    const configs = listKubeconfigFiles();
    if (!configs) {
        return;
    }
    const selected = await vscode.window.showQuickPick(configs, { placeHolder: 'Select a kubeconfig file' });
    if (!selected) {
        return;
    }
    if (selected === 'config') {
        clearKubeconfig();
        return;
    }
    saveKubeconfig(path.join(KUBE_DIR, selected));
    vscode.window.showInformationMessage(`KUBECONFIG set to ${selected}`);
    refreshStatusBar();
}

function clearKubeconfig() {
    if (fs.existsSync(KUBECONFIG_FILE)) {
        fs.unlinkSync(KUBECONFIG_FILE);
        vscode.window.showInformationMessage('KUBECONFIG environment file cleared.');
    } else {
        vscode.window.showInformationMessage('No KUBECONFIG environment file to clear.');
    }
    refreshStatusBar();
}

async function getResource() {
    const namespaces = await listNamespaces();
    if (!namespaces) {
        return;
    }
    const namespace = await vscode.window.showQuickPick(namespaces, { placeHolder: 'Select a namespace' });
    if (!namespace) {
        return;
    }

    const typesResult = await kubectl(['api-resources', '--verbs=list', '--namespaced=true', '-o', 'name']);
    if (typesResult.code !== 0) {
        await reportFailure(typesResult, 'Failed to get resource types');
        return;
    }
    const types = parseNames(typesResult.stdout);

    // one kubectl call for all types; types the user may not list still print errors to
    // stderr and a non-zero exit code, but the rest of the output is valid
    const objects = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: `Listing resources in ${namespace}` },
        () => kubectl(['get', types.join(','), '-n', namespace, '-o', 'name']));
    const groups = groupByType(objects.stdout);
    if (groups.size === 0) {
        if (objects.code !== 0) {
            await reportFailure(objects, `Failed to list resources in ${namespace}`);
        } else {
            vscode.window.showInformationMessage(`No resources found in namespace ${namespace}.`);
        }
        return;
    }

    const type = await vscode.window.showQuickPick([...groups.keys()], { placeHolder: 'Select a resource type' });
    if (!type) {
        return;
    }
    const resource = await vscode.window.showQuickPick(groups.get(type) ?? [], { placeHolder: 'Select a resource' });
    if (!resource) {
        return;
    }
    await runAndShow(['get', resource, '-n', namespace, '-o', 'yaml'], { showOutput: true, notify: false });
}

// ---------- status bar ----------

let statusBarRefresh = 0;

async function refreshStatusBar() {
    if (!settings().showStatusBar) {
        statusBarItem.hide();
        return;
    }
    const refresh = ++statusBarRefresh;
    const kubeconfig = readKubeconfig();
    const result = await kubectl(['config', 'view', '--minify', '-o', 'jsonpath={.current-context}|{..namespace}'], kubeconfig);
    if (refresh !== statusBarRefresh) {
        return; // a newer refresh is running
    }
    if (result.spawnError) {
        statusBarItem.hide(); // no kubectl: stay out of the way
        return;
    }

    const [context, namespace] = result.code === 0 ? result.stdout.trim().split('|') : [];
    statusBarItem.text = context
        ? `$(server-environment) ${context} / ${namespace || 'default'}`
        : '$(server-environment) no context';
    statusBarItem.tooltip = [
        `Context: ${context || '-'}`,
        `Namespace: ${namespace || 'default'}`,
        `Kubeconfig: ${kubeconfig || 'kubectl default'}`,
        '',
        'Click to switch context or namespace',
    ].join('\n');
    statusBarItem.show();
}

async function statusBarMenu() {
    const items: (vscode.QuickPickItem & { command: string })[] = [
        { label: '$(server-environment) Set Context', command: `${SECTION}.setContext` },
        { label: '$(symbol-namespace) Set Namespace', command: `${SECTION}.setNamespace` },
        { label: '$(file) Set KUBECONFIG', command: `${SECTION}.setKubeconfig` },
        { label: '$(refresh) Refresh', command: `${SECTION}.refreshStatusBar` },
    ];
    const selected = await vscode.window.showQuickPick(items, { placeHolder: 'Kubernetes' });
    if (selected) {
        vscode.commands.executeCommand(selected.command);
    }
}

// ---------- activation ----------

export function activate(context: vscode.ExtensionContext) {
    outputChannel = vscode.window.createOutputChannel(SECTION);
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
    statusBarItem.command = `${SECTION}.statusBarMenu`;
    statusBarItem.name = 'Kubernetes context';

    const commands: Record<string, (...args: never[]) => unknown> = {
        apply: (uri?: vscode.Uri) => runManifestCommand('apply', uri),
        delete: (uri?: vscode.Uri) => runManifestCommand('delete', uri),
        describe: (uri?: vscode.Uri) => runManifestCommand('describe', uri),
        get: (uri?: vscode.Uri) => runManifestCommand('get', uri),
        diff: (uri?: vscode.Uri) => runManifestCommand('diff', uri),
        setContext,
        getCurrentContext: showCurrentContext,
        getCurrentNamespace: showCurrentNamespace,
        setNamespace,
        createNamespace,
        setKubeconfig,
        clearKubeconfig,
        getResource,
        getCRDs: () => runGetCommand('crds', false),
        statusBarMenu,
        refreshStatusBar,
    };
    for (const [name, resource] of GET_COMMANDS) {
        commands[`get${name}`] = () => runGetCommand(resource, false);
        commands[`get${name}All`] = () => runGetCommand(resource, true);
        commands[`get${name}All-menu`] = () => runGetCommand(resource, true);
    }

    context.subscriptions.push(
        outputChannel,
        statusBarItem,
        vscode.workspace.registerTextDocumentContentProvider('k8s-helpers', k8sProvider),
        ...Object.entries(commands).map(([name, handler]) =>
            vscode.commands.registerCommand(`${SECTION}.${name}`, handler)),
        // pick up context changes made outside VS Code (e.g. kubectl in a terminal)
        vscode.window.onDidChangeWindowState(state => {
            if (state.focused) {
                refreshStatusBar();
            }
        }),
        vscode.workspace.onDidChangeConfiguration(event => {
            if (event.affectsConfiguration(SECTION)) {
                refreshStatusBar();
            }
        }),
    );

    refreshStatusBar();
}

export function deactivate() {
    // nothing to clean up: disposables are released via context.subscriptions
}
