/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BrowserWindow, BrowserWindowConstructorOptions, Session, session } from 'electron';

export interface ICodeWorkbenchHost {
	readonly session: Session;
	createWindow(options: BrowserWindowConstructorOptions): BrowserWindow;
	ownsWorkbenchProcess(processId: number): boolean;
}

let workbenchHost: ICodeWorkbenchHost | undefined;

export function setCodeWorkbenchHost(host: ICodeWorkbenchHost): void {
	if (workbenchHost) {
		throw new Error('A Code workbench host is already registered.');
	}

	workbenchHost = host;
}

export function getCodeWorkbenchHost(): ICodeWorkbenchHost | undefined {
	return workbenchHost;
}

export function getCodeWorkbenchSession(): Session {
	return workbenchHost?.session ?? session.defaultSession;
}
