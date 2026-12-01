# Change Log

All notable changes to the "k8s-helpers-ext" extension will be documented in this file.

## 1.3.0

- fix: commands failed on Windows after selecting a context or kubeconfig
- fix: Create Namespace validates the name; kubectl now runs without a shell
- status bar shows the current context and namespace; click to switch
- new settings: kubectlPath, hiddenNamespaces, showStatusBar
- Get Resource is much faster (one kubectl call instead of one per resource type)
- Output panel output goes to a single channel instead of a new one per command
- large outputs (over 1 MB) no longer fail

## 1.2.7

- README: documents all commands, context/namespace/kubeconfig handling and the outputType setting
- updated build tooling (TypeScript 6, ESLint 10) and added tests

## 1.2.6

fixes for tab creation and k8s context saving

## 1.2.5

tab always opens data in same tab - use file

## 1.2.4

tab always opens data in same tab, there is new option newTab to open always in different one

## 1.2.3

add K8s-helpers-ext option in setting to pick output type (new tab or output)

## 1.2.2

repo cleanup

## 1.2.1

k8s: Get Resource - filter out resource types that do not have objects

## 1.2.0

add k8s: Get Resource

## 1.1.0

if multiple configs exist in ~/.kube on selecting context read all of them

## 1.0.0

nicer menus

## 0.0.7

for apply and delete, do not open output since notification is enough

## 0.0.6

better naming of commands

## 0.0.5

react better on ctr+shift+p

## 0.0.4

Add lots more commands

## 0.0.3

Fix Diff command

## 0.0.2

Add license

## 0.0.1

Initial release
