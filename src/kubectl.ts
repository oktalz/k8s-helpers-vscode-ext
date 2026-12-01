// kubectl process handling. Kept free of the vscode API so it can be tested on its own.
import { execFile } from 'child_process';

export interface KubectlOptions {
    /** kubectl executable: a name on PATH or a full path */
    kubectlPath: string;
    /** kubeconfig file passed to kubectl through the KUBECONFIG env variable; empty = kubectl default */
    kubeconfig?: string;
}

export interface KubectlResult {
    stdout: string;
    stderr: string;
    /** process exit code, 0 on success; -1 when kubectl did not run (see spawnError) */
    code: number;
    /** set when kubectl could not be started at all, e.g. it was not found */
    spawnError?: string;
}

// `kubectl get -o yaml` of a large namespace easily exceeds Node's 1 MB default
const MAX_BUFFER = 64 * 1024 * 1024;

/**
 * Runs kubectl without a shell: arguments are passed as-is (no quoting or injection issues)
 * and KUBECONFIG is set in the environment, which works the same on Windows, Linux and macOS.
 */
export function runKubectl(args: string[], options: KubectlOptions): Promise<KubectlResult> {
    const env = { ...process.env };
    if (options.kubeconfig) {
        env.KUBECONFIG = options.kubeconfig;
    }

    return new Promise(resolve => {
        execFile(options.kubectlPath, args, { env, maxBuffer: MAX_BUFFER, windowsHide: true }, (error, stdout, stderr) => {
            if (!error) {
                resolve({ stdout, stderr, code: 0 });
                return;
            }
            const code = (error as { code?: unknown }).code;
            if (typeof code === 'number') {
                resolve({ stdout, stderr, code });
                return;
            }
            const spawnError = code === 'ENOENT'
                ? `kubectl not found ("${options.kubectlPath}")`
                : error.message;
            resolve({ stdout, stderr, code: -1, spawnError });
        });
    });
}

/** The command line as a user would type it, for display only. */
export function formatCommand(args: string[], kubeconfig?: string): string {
    const quoted = args.map(arg => /[\s"'&|;<>()$`\\]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);
    const prefix = kubeconfig ? `KUBECONFIG=${kubeconfig} ` : '';
    return `${prefix}kubectl ${quoted.join(' ')}`;
}

/** Parses `kubectl get <type> -o name` output ("namespace/foo") into bare names ("foo"). */
export function parseNames(stdout: string): string[] {
    return stdout.split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line.length > 0)
        .map(line => line.substring(line.indexOf('/') + 1));
}

/**
 * Groups `kubectl get <type1>,<type2> -o name` output ("deployment.apps/web") by type.
 * Values keep the full "type/name" form, which `kubectl get` accepts directly.
 */
export function groupByType(stdout: string): Map<string, string[]> {
    const groups = new Map<string, string[]>();
    for (const line of stdout.split(/\r?\n/).map(l => l.trim())) {
        const slash = line.indexOf('/');
        if (slash <= 0) {
            continue;
        }
        const type = line.substring(0, slash);
        const list = groups.get(type) ?? [];
        list.push(line);
        groups.set(type, list);
    }
    return new Map([...groups.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

/** Kubernetes namespace names must be RFC 1123 labels. Returns an error message or undefined. */
export function validateNamespaceName(name: string): string | undefined {
    if (name.length > 63) {
        return 'Must be at most 63 characters.';
    }
    if (!/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(name)) {
        return 'Use lowercase letters, digits and "-", starting and ending with a letter or digit.';
    }
    return undefined;
}
