/*---------------------------------------------------------------------------------------------
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isEqualOrParent } from '../../base/common/resources.js';
import { URI } from '../../base/common/uri.js';
import { ipcRenderer } from '../../base/parts/sandbox/electron-browser/globals.js';
import { isCodeEditor, isDiffEditor } from '../../editor/browser/editorBrowser.js';
import { Range } from '../../editor/common/core/range.js';
import { IInstantiationService } from '../../platform/instantiation/common/instantiation.js';
import { IWorkspaceContextService } from '../../platform/workspace/common/workspace.js';
import { EditorResourceAccessor, EditorsOrder, SideBySideEditor } from '../common/editor.js';
import { IEditorService } from '../services/editor/common/editorService.js';

const requestChannel = 'vscode:t3-workbench-request';
const resultChannel = 'vscode:t3-workbench-result';
const maxSelectionLength = 12_000;

type EditorAction =
	| { type: 'inspect' }
	| { type: 'open'; location: { path: string; line?: number; column?: number } };

export function connectT3Editor(instantiationService: IInstantiationService) {
	const { editors, workspace } = instantiationService.invokeFunction(accessor => ({
		editors: accessor.get(IEditorService),
		workspace: accessor.get(IWorkspaceContextService)
	}));
	const root = workspace.getWorkspace().folders[0]?.uri;
	if (!root || root.scheme !== 'file') {
		return { dispose() { } };
	}
	const inWorkspace = (uri: URI | undefined) =>
		uri?.scheme === 'file' && isEqualOrParent(uri, root) ? uri.fsPath : null;

	const run = async (expectedRoot: string, action: EditorAction) => {
		if (expectedRoot !== root.fsPath) {
			throw new Error('Code - OSS is displaying a different workspace.');
		}
		if (action.type === 'open') {
			const { path, line, column = 1 } = action.location;
			const resource = URI.file(path);
			if (!inWorkspace(resource)) {
				throw new Error('The file is outside this workspace.');
			}
			const pane = await editors.openEditor({
				resource,
				options: {
					pinned: true,
					preserveFocus: true,
					revealIfOpened: true,
					selection: line === undefined ? undefined : { startLineNumber: line, startColumn: column }
				}
			});
			if (!pane) {
				throw new Error(`Code - OSS could not open ${path}.`);
			}
			return { type: 'opened', path };
		}

		const openFiles = new Set<string>();
		for (const { editor } of editors.getEditors(EditorsOrder.MOST_RECENTLY_ACTIVE)) {
			for (const side of [SideBySideEditor.PRIMARY, SideBySideEditor.SECONDARY] as const) {
				const path = inWorkspace(EditorResourceAccessor.getOriginalUri(editor, { supportSideBySide: side }));
				if (path) {
					openFiles.add(path);
				}
			}
		}

		const control = editors.activeTextEditorControl;
		const editor = isDiffEditor(control)
			? control.getOriginalEditor().hasTextFocus() ? control.getOriginalEditor() : control.getModifiedEditor()
			: isCodeEditor(control) ? control : undefined;
		const model = editor?.getModel();
		const modelPath = inWorkspace(model?.uri);
		const activeFile = modelPath ?? inWorkspace(
			EditorResourceAccessor.getOriginalUri(editors.activeEditor, { supportSideBySide: SideBySideEditor.PRIMARY })
		);
		const range = editor?.getSelection();
		let selection = null;
		if (model && modelPath && range && !range.isEmpty()) {
			const start = model.getOffsetAt(range.getStartPosition());
			const end = model.getOffsetAt(range.getEndPosition());
			const truncated = end - start > maxSelectionLength;
			const text = model.getValueInRange(truncated
				? Range.fromPositions(range.getStartPosition(), model.getPositionAt(start + maxSelectionLength))
				: range);
			selection = {
				path: modelPath,
				startLine: range.startLineNumber,
				startColumn: range.startColumn,
				endLine: range.endLineNumber,
				endColumn: range.endColumn,
				text,
				truncated
			};
		}
		return { type: 'state', state: { openFiles: [...openFiles], activeFile, selection } };
	};

	const handle = (_event: unknown, id: unknown, expectedRoot: unknown, action: unknown) => {
		void run(expectedRoot as string, action as EditorAction).then(
			result => ipcRenderer.send(resultChannel, id, result),
			(error: unknown) => ipcRenderer.send(resultChannel, id, {
				type: 'error',
				message: error instanceof Error ? error.message : String(error)
			})
		);
	};
	ipcRenderer.on(requestChannel, handle);
	ipcRenderer.send('vscode:t3-workbench-ready', root.fsPath);
	return { dispose: () => ipcRenderer.removeListener(requestChannel, handle) };
}
