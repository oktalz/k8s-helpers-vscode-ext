# k8s-helpers-ext

Run common `kubectl` commands straight from VS Code: right-click a YAML manifest to apply, delete, diff or inspect it, and switch contexts, namespaces and kubeconfig files without leaving the editor.

## Requirements

`kubectl` must be installed and on your `PATH`.

## Features

All commands are in the right-click menu of YAML files (editor and Explorer) and in the Command Palette, prefixed with `k8s:`.

### Manifest commands

Run against the current or selected YAML file (`kubectl <command> -f <file>`):

| Command | What it does |
|---|---|
| `k8s: Apply` | `kubectl apply -f` |
| `k8s: Delete` | `kubectl delete -f` |
| `k8s: Other` → `Describe` | `kubectl describe -f` |
| `k8s: Other` → `Get` | `kubectl get -f -o yaml` |
| `k8s: Other` → `Diff` | `kubectl diff -f` (shows what would change in the cluster) |

### Context, namespace and kubeconfig

| Command | What it does |
|---|---|
| `k8s: Set Context` | Lists contexts from every kubeconfig in `~/.kube` (`config` and any `*.config` file) and switches to the one you pick |
| `k8s: Current Context` | Shows the active context |
| `k8s: Set Namespace` | Picks a namespace and sets it on the current context |
| `k8s: Current Namespace` | Shows the namespace of the current context |
| `k8s: Create Namespace` | Creates a namespace and switches to it |
| `k8s: set KUBECONFIG env` | Picks a kubeconfig file from `~/.kube` to use for all commands |
| `k8s: clear KUBECONFIG env` | Goes back to the default kubeconfig |

The selected kubeconfig is saved in `~/.k8s-helper/.env`, so it is kept across VS Code restarts.

### Cluster info

`k8s: Info` and `k8s: Info (All Namespaces)` list resources in the current namespace or in all namespaces:

- **Core:** Pods, Services, Ingresses
- **Workloads:** Deployments, StatefulSets, DaemonSets, ReplicaSets
- **Batch:** Jobs, CronJobs
- **Custom:** CRDs
- **Gateway API:** GatewayClasses, Gateways, HTTPRoutes, GRPCRoutes, TLSRoutes, TCPRoutes, UDPRoutes

`k8s: Get Resource` lets you pick a namespace, then a resource type (only types that have objects in that namespace are shown), then a resource, and opens it as YAML.

## Extension Settings

| Setting | Default | Values |
|---|---|---|
| `k8s-helpers-ext.outputType` | `tab` | `tab`: reuse a single output tab<br>`newTab`: open every result in a new tab<br>`outputChannel`: write to the **Output** panel |

`Apply` and `Delete` only show a notification on success; the full output is shown when a command fails.

## Release Notes

See [CHANGELOG.md](CHANGELOG.md).
