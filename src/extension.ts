// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';

const CONFIG_SECTION = 'rust-derive-order';
const CONFIG_KEY = 'preferredOrder';
const CONFIG_KEY_DEBOUNCE = 'debounceTime';
const DIAGNOSTIC_SOURCE = 'rust-derive-order';
const DIAGNOSTIC_CODE = 'derive-order';

type DeriveAttribute = {
	range: vscode.Range;
	innerRange: vscode.Range;
	innerText: string;
	startOffset: number;
	endOffset: number;
};

type ParsedPart = {
	fullName: string | null;
	simpleName: string | null;
	raw: string;
	leadingWhitespace: string;
	trailingSuffix: string;
};

export function activate(context: vscode.ExtensionContext) {
	const diagnostics = vscode.languages.createDiagnosticCollection(DIAGNOSTIC_SOURCE);
	context.subscriptions.push(diagnostics);
	const refreshTimers = new Map<string, NodeJS.Timeout>();

	const refreshDocument = (document: vscode.TextDocument) => {
		if (!shouldAnalyzeDocument(document)) {
			diagnostics.delete(document.uri);
			return;
		}
		const preferredOrder = getPreferredOrder();
		const deriveAttributes = findDeriveAttributes(document);
		const deriveGroups = groupDeriveAttributes(document, deriveAttributes);
		const newDiagnostics: vscode.Diagnostic[] = [];

		for (const group of deriveGroups) {
			if (isOutOfOrderGroup(group, preferredOrder)) {
				const message = `Derive order does not match preferred order: ${preferredOrder.join(', ')}`;
				const diagnostic = new vscode.Diagnostic(group[0].range, message, vscode.DiagnosticSeverity.Warning);
				diagnostic.source = DIAGNOSTIC_SOURCE;
				diagnostic.code = DIAGNOSTIC_CODE;
				newDiagnostics.push(diagnostic);
			}
		}

		diagnostics.set(document.uri, newDiagnostics);
	};

	const scheduleRefresh = (document: vscode.TextDocument) => {
		if (!shouldAnalyzeDocument(document)) {
			diagnostics.delete(document.uri);
			return;
		}
		const debounceMs = getDebounceTimeMs();
		const key = document.uri.toString();
		const existing = refreshTimers.get(key);
		if (existing) {
			clearTimeout(existing);
		}
		const timeout = setTimeout(() => {
			refreshTimers.delete(key);
			refreshDocument(document);
		}, debounceMs);
		refreshTimers.set(key, timeout);
	};

	context.subscriptions.push(
		vscode.workspace.onDidOpenTextDocument(refreshDocument),
		vscode.workspace.onDidChangeTextDocument((event) => scheduleRefresh(event.document)),
		vscode.workspace.onDidCloseTextDocument((document) => {
			const key = document.uri.toString();
			const existing = refreshTimers.get(key);
			if (existing) {
				clearTimeout(existing);
				refreshTimers.delete(key);
			}
		}),
		vscode.workspace.onDidChangeConfiguration((event) => {
			if (
				event.affectsConfiguration(`${CONFIG_SECTION}.${CONFIG_KEY}`) ||
				event.affectsConfiguration(`${CONFIG_SECTION}.${CONFIG_KEY_DEBOUNCE}`)
			) {
				vscode.workspace.textDocuments.forEach(refreshDocument);
			}
		})
	);

	vscode.workspace.textDocuments.forEach(refreshDocument);

	const codeActionsProvider: vscode.CodeActionProvider = {
		provideCodeActions(document, _range, context) {
			if (!shouldAnalyzeDocument(document)) {
				return [];
			}
			const preferredOrder = getPreferredOrder();
			const deriveAttributes = findDeriveAttributes(document);
			const deriveGroups = groupDeriveAttributes(document, deriveAttributes);
			const actions: vscode.CodeAction[] = [];

			for (const group of deriveGroups) {
				const matchingDiagnostic = context.diagnostics.find(
					(diagnostic) =>
						diagnostic.source === DIAGNOSTIC_SOURCE &&
						diagnostic.code === DIAGNOSTIC_CODE &&
						diagnostic.range.isEqual(group[0].range)
				);
				if (!matchingDiagnostic) {
					continue;
				}

				const reordered = reorderGroupInnerText(group, preferredOrder);
				const action = new vscode.CodeAction('Reorder derives', vscode.CodeActionKind.QuickFix);
				action.diagnostics = [matchingDiagnostic];
				action.isPreferred = true;
				const edit = new vscode.WorkspaceEdit();
				for (const attribute of group) {
					const newInnerText = reordered.newInnerTexts.get(attribute) ?? attribute.innerText;
					edit.replace(document.uri, attribute.innerRange, newInnerText);
				}
				action.edit = edit;
				actions.push(action);
			}

			return actions;
		}
	};

	context.subscriptions.push(
		vscode.languages.registerCodeActionsProvider({ language: 'rust' }, codeActionsProvider, {
			providedCodeActionKinds: [vscode.CodeActionKind.QuickFix]
		})
	);
}

export function deactivate() {}

function shouldAnalyzeDocument(document: vscode.TextDocument): boolean {
	if (document.languageId !== 'rust') {
		return false;
	}

	if (document.uri.scheme === 'untitled') {
		return true;
	}

	return vscode.workspace.getWorkspaceFolder(document.uri) !== undefined;
}

function getPreferredOrder(): string[] {
	const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
	const raw = config.get<string>(CONFIG_KEY, 'Clone, Copy');
	return raw
		.split(',')
		.map((value) => value.trim())
		.filter((value) => value.length > 0);
}

function getDebounceTimeMs(): number {
	const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
	const raw = config.get<number>(CONFIG_KEY_DEBOUNCE, 1000);
	const normalized = Number.isFinite(raw) ? raw : 1000;
	return Math.max(0, normalized);
}

function findDeriveAttributes(document: vscode.TextDocument): DeriveAttribute[] {
	const text = document.getText();
	const regex = /#\s*\[\s*derive\s*\(/g;
	const attributes: DeriveAttribute[] = [];
	let match: RegExpExecArray | null;

	while ((match = regex.exec(text)) !== null) {
		const start = match.index;
		const startParen = match.index + match[0].lastIndexOf('(');
		let depth = 1;
		let index = startParen + 1;
		while (index < text.length && depth > 0) {
			const ch = text[index];
			if (ch === '(') {
				depth += 1;
			} else if (ch === ')') {
				depth -= 1;
			}
			index += 1;
		}
		if (depth !== 0) {
			continue;
		}

		const endParen = index - 1;
		const closeBracket = text.indexOf(']', index);
		if (closeBracket === -1) {
			continue;
		}

		const range = new vscode.Range(document.positionAt(start), document.positionAt(closeBracket + 1));
		const innerRange = new vscode.Range(document.positionAt(startParen + 1), document.positionAt(endParen));
		const innerText = text.slice(startParen + 1, endParen);
		attributes.push({ range, innerRange, innerText, startOffset: start, endOffset: closeBracket + 1 });
	}

	return attributes;
}

function groupDeriveAttributes(
	document: vscode.TextDocument,
	attributes: DeriveAttribute[]
): DeriveAttribute[][] {
	if (attributes.length === 0) {
		return [];
	}
	const text = document.getText();
	const ordered = [...attributes].sort((a, b) => a.startOffset - b.startOffset);
	const groups: DeriveAttribute[][] = [];
	let currentGroup: DeriveAttribute[] = [];

	for (const attribute of ordered) {
		if (currentGroup.length === 0) {
			currentGroup.push(attribute);
			continue;
		}
		const previous = currentGroup[currentGroup.length - 1];
		const between = text.slice(previous.endOffset, attribute.startOffset);
		if (/^\s*$/.test(between)) {
			currentGroup.push(attribute);
		} else {
			groups.push(currentGroup);
			currentGroup = [attribute];
		}
	}
	if (currentGroup.length > 0) {
		groups.push(currentGroup);
	}
	return groups;
}

function normalizePreferredName(name: string): string {
	return name.split('::').pop() ?? name;
}

function parsePartsFromSegments(parts: string[]): ParsedPart[] {
	return parts.map((part) => {
		const match = part.match(/^(\s*)([A-Za-z_][A-Za-z0-9_:]*)/);
		if (!match) {
			return {
				fullName: null,
				simpleName: null,
				raw: part,
				leadingWhitespace: '',
				trailingSuffix: part
			};
		}
		const leadingWhitespace = match[1];
		const fullName = match[2];
		const simpleName = normalizePreferredName(fullName);
		const trailingSuffix = part.slice(match[0].length);
		return { fullName, simpleName, raw: part, leadingWhitespace, trailingSuffix };
	});
}

function parseParts(innerText: string): ParsedPart[] {
	return parsePartsFromSegments(innerText.split(','));
}


function isOutOfOrderGroup(group: DeriveAttribute[], preferredOrder: string[]): boolean {
	const indexMap = new Map(
		preferredOrder.map((name, index) => [normalizePreferredName(name), index])
	);
	let lastIndex = -1;

	for (const attribute of group) {
		const parts = parseParts(attribute.innerText);
		for (const part of parts) {
			if (!part.simpleName || !indexMap.has(part.simpleName)) {
				continue;
			}
			const currentIndex = indexMap.get(part.simpleName) ?? -1;
			if (currentIndex < lastIndex) {
				return true;
			}
			lastIndex = currentIndex;
		}
	}

	return false;
}

function reorderGroupInnerText(
	group: DeriveAttribute[],
	preferredOrder: string[]
): { newInnerTexts: Map<DeriveAttribute, string> } {
	const preferredNames = preferredOrder.map((name) => normalizePreferredName(name));
	const preferredSet = new Set(preferredNames);
	const attributesData = group.map((attribute) => {
		const parts = attribute.innerText.split(',');
		const parsed = parsePartsFromSegments(parts);
		return { attribute, parts, parsed };
	});

	type Slot = {
		attrIndex: number;
		partIndex: number;
		fullName: string;
		simpleName: string;
		leadingWhitespace: string;
		trailingSuffix: string;
	};

	const slots: Slot[] = [];
	attributesData.forEach((data, attrIndex) => {
		data.parsed.forEach((part, partIndex) => {
			if (part.fullName && part.simpleName && preferredSet.has(part.simpleName)) {
				slots.push({
					attrIndex,
					partIndex,
					fullName: part.fullName,
					simpleName: part.simpleName,
					leadingWhitespace: part.leadingWhitespace,
					trailingSuffix: part.trailingSuffix
				});
			}
		});
	});

	const newPartsByAttr = attributesData.map((data) => data.parts.slice());
	const newInnerTexts = new Map<DeriveAttribute, string>();

	if (slots.length <= 1) {
		for (const data of attributesData) {
			newInnerTexts.set(data.attribute, data.attribute.innerText);
		}
		return { newInnerTexts };
	}

	const firstSlots: Slot[] = [];
	const firstSlotByName = new Map<string, Slot>();
	for (const slot of slots) {
		if (!firstSlotByName.has(slot.simpleName)) {
			firstSlotByName.set(slot.simpleName, slot);
			firstSlots.push(slot);
		}
	}

	if (firstSlots.length > 1) {
		const orderedItems: Array<{ fullName: string }> = [];
		for (const name of preferredNames) {
			const slot = firstSlotByName.get(name);
			if (slot) {
				orderedItems.push({ fullName: slot.fullName });
			}
		}

		for (let index = 0; index < firstSlots.length; index += 1) {
			const slot = firstSlots[index];
			const item = orderedItems[index];
			if (!item) {
				continue;
			}
			newPartsByAttr[slot.attrIndex][slot.partIndex] =
				`${slot.leadingWhitespace}${item.fullName}${slot.trailingSuffix}`;
		}
	}

	attributesData.forEach((data, index) => {
		newInnerTexts.set(data.attribute, newPartsByAttr[index].join(','));
	});

	return { newInnerTexts };
}
