import * as assert from 'assert';
import * as vscode from 'vscode';

const CONFIG_SECTION = 'rust-derive-order';
const CONFIG_KEY = 'preferredOrder';
const DIAGNOSTIC_SOURCE = 'rust-derive-order';

suite('Derive Order Extension', () => {
	const setPreferredOrder = async (value: string) => {
		const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
		await config.update(CONFIG_KEY, value, vscode.ConfigurationTarget.Global);
	};

	const openRustDocument = async (content: string): Promise<vscode.TextDocument> => {
		const doc = await vscode.workspace.openTextDocument({ language: 'rust', content });
		await vscode.window.showTextDocument(doc, { preview: false, preserveFocus: false });
		return doc;
	};

	const getDiagnostics = (doc: vscode.TextDocument) =>
		vscode.languages.getDiagnostics(doc.uri).filter((diagnostic) => diagnostic.source === DIAGNOSTIC_SOURCE);

	const waitForDiagnostics = async (doc: vscode.TextDocument, expectedCount: number) => {
		const start = Date.now();
		while (Date.now() - start < 1000) {
			const diagnostics = getDiagnostics(doc);
			if (diagnostics.length === expectedCount) {
				return diagnostics;
			}
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		return getDiagnostics(doc);
	};

	suiteTeardown(async () => {
		const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
		await config.update(CONFIG_KEY, undefined, vscode.ConfigurationTarget.Global);
	});

	test('Diagnostics identify out-of-order derives for Clone, Copy case pt1', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{ content: '#[derive(Clone, Copy)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Clone, Copy, Default)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Clone, Default, Copy)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Debug, Clone, Copy)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Debug, Default, Clone, Copy)]\nstruct A;', expected: 0 },
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, testCase.expected);
			assert.strictEqual(diagnostics.length, testCase.expected, testCase.content);
		}
	});

	test('Diagnostics identify out-of-order derives for Clone, Copy case pt2', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{ content: '#[derive(Copy, Clone)]\nstruct A;', expected: 1 },
			{ content: '#[derive(Copy, Clone, Default)]\nstruct A;', expected: 1 },
			{ content: '#[derive(Copy, Default, Clone)]\nstruct A;', expected: 1 },
			{ content: '#[derive(Debug, Copy, Clone)]\nstruct A;', expected: 1 },
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, testCase.expected);
			assert.strictEqual(diagnostics.length, testCase.expected, testCase.content);
		}
	});

	test('Quick fix reorders derives for Clone, Copy case', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{
				content: '#[derive(Copy, Clone)]\nstruct A;',
				expected: '#[derive(Clone, Copy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, Clone, Default)]\nstruct A;',
				expected: '#[derive(Clone, Copy, Default)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, Default, Clone)]\nstruct A;',
				expected: '#[derive(Clone, Default, Copy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, Default, Clone)]//We need copy and clone\nstruct A;',
				expected: '#[derive(Clone, Default, Copy)]//We need copy and clone\nstruct A;'
			},
			{
				content: '#[derive(Copy, Default, Clone)]//We need copy and clone',
				expected: '#[derive(Clone, Default, Copy)]//We need copy and clone'
			}
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Diagnostics identify out-of-order derives for Partial Eq, Eq case', async () => {

		await setPreferredOrder('PartialEq, Eq');
		const cases = [
			{ content: '#[derive(PartialEq, Eq)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Eq, PartialEq)]\nstruct A;', expected: 1 },
			{ content: '#[derive(PartialEq, Eq, Default)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Eq, PartialEq, Default)]\nstruct A;', expected: 1 },
			{ content: '#[derive(Eq, Default, PartialEq)]\nstruct A;', expected: 1 },
			{ content: '#[derive(PartialEq, Default, Eq)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Debug, PartialEq, Eq)]\nstruct A;', expected: 0 },
			{ content: '#[derive(Debug, Eq, PartialEq)]\nstruct A;', expected: 1 },
			{ content: '#[derive(Debug, Default, PartialEq, Eq)]\nstruct A;', expected: 0 },
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, testCase.expected);
			assert.strictEqual(diagnostics.length, testCase.expected, testCase.content);
		}
	});

	test('Quick fix reorders derives for Partial Eq, Eq case', async () => {

		await setPreferredOrder('PartialEq, Eq');
		const cases = [
			{
				content: '#[derive(Eq, PartialEq)]\nstruct A;',
				expected: '#[derive(PartialEq, Eq)]\nstruct A;'
			},
			{
				content: '#[derive(Eq, PartialEq, Default)]\nstruct A;',
				expected: '#[derive(PartialEq, Eq, Default)]\nstruct A;'
			},
			{
				content: '#[derive(Eq, Default, PartialEq)]\nstruct A;',
				expected: '#[derive(PartialEq, Default, Eq)]\nstruct A;'
			}
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should preserve multiline formatting', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{
				content: '#[derive(Copy,\nClone)]\nstruct A;',
				expected: '#[derive(Clone,\nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, \nClone)]\nstruct A;',
				expected: '#[derive(Clone, \nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy,\n Clone)]\nstruct A;',
				expected: '#[derive(Clone,\n Copy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy,\nDefault,\nClone)]\nstruct A;',
				expected: '#[derive(Clone,\nDefault,\nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, \nDefault, \nClone)]\nstruct A;',
				expected: '#[derive(Clone, \nDefault, \nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, \n\nDefault, \nClone)]\nstruct A;',
				expected: '#[derive(Clone, \n\nDefault, \nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, \n\nDefault, \n\nClone)]\nstruct A;',
				expected: '#[derive(Clone, \n\nDefault, \n\nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, \nDefault, \n\nClone)]\nstruct A;',
				expected: '#[derive(Clone, \nDefault, \n\nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, //A comment\nDefault, \nClone)]\nstruct A;',
				expected: '#[derive(Clone, //A comment\nDefault, \nCopy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, //A comment saying Clone\nDefault, \nClone)]\nstruct A;',
				expected: '#[derive(Clone, //A comment saying Clone\nDefault, \nCopy)]\nstruct A;'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should maintain namespaces for clone copy', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{
				content: '#[derive(core::marker::Copy, core::clone::Clone)]',
				expected: '#[derive(core::clone::Clone, core::marker::Copy)]'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should maintain namespaces for eq partialeq', async () => {

		await setPreferredOrder('PartialEq, Eq');
		const cases = [
			{
				content: '#[derive(std::cmp::Eq, std::cmp::PartialEq)]',
				expected: '#[derive(std::cmp::PartialEq, std::cmp::Eq)]'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should maintain arbitrary namespaces', async () => {

		await setPreferredOrder('MyDerive, AnotherDerive');
		const cases = [
			{
				content: '#[derive(egg::fish::AnotherDerive, stick::rock::MyDerive)]',
				expected: '#[derive(stick::rock::MyDerive, egg::fish::AnotherDerive)]'
			},
			{
				content: '#[derive(fish::AnotherDerive, rock::MyDerive)]',
				expected: '#[derive(rock::MyDerive, fish::AnotherDerive)]'
			},
			{
				content: '#[derive(egg::leg::fish::AnotherDerive, stick::dog::rock::MyDerive)]',
				expected: '#[derive(stick::dog::rock::MyDerive, egg::leg::fish::AnotherDerive)]'
			},
			{
				content: '#[derive(egg::leg::fish::AnotherDerive, dog::rock::MyDerive)]',
				expected: '#[derive(dog::rock::MyDerive, egg::leg::fish::AnotherDerive)]'
			},
			{
				content: '#[derive(egg::fish::AnotherDerive,\nstick::rock::MyDerive)]',
				expected: '#[derive(stick::rock::MyDerive,\negg::fish::AnotherDerive)]'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should preserve trailing commas', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{
				content: '#[derive(Copy, Clone,)]',
				expected: '#[derive(Clone, Copy,)]'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should be okay with empty derive', async () => {

		await setPreferredOrder('Clone, Copy');
		const cases = [
			{ content: '#[derive()]\nstruct A;', expected: 0 },
			{ content: '#[derive()]', expected: 0 },
			{ content: '#[derive(Leg)]', expected: 0 },
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, testCase.expected);
			assert.strictEqual(diagnostics.length, testCase.expected, testCase.content);
		}
	});

	test('Quick fix reorders derives for Clone, Copy, PartialEq, Eq case', async () => {

		await setPreferredOrder('Clone, Copy, PartialEq, Eq');
		const cases = [
			{
				content: '#[derive(Copy, Clone, PartialEq, Eq)]\nstruct A;',
				expected: '#[derive(Clone, Copy, PartialEq, Eq)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, Clone, Eq, PartialEq)]\nstruct A;',
				expected: '#[derive(Clone, Copy, PartialEq, Eq)]\nstruct A;'
			},
			{
				content: '#[derive(Clone, Copy, Eq, PartialEq)]\nstruct A;',
				expected: '#[derive(Clone, Copy, PartialEq, Eq)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, Clone, Default, Eq, PartialEq)]\nstruct A;',
				expected: '#[derive(Clone, Copy, Default, PartialEq, Eq)]\nstruct A;'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should handle multiple derive attributes on the same struct', async () => {
		await setPreferredOrder('Clone, Copy');

		const cases = [
			{
				content: '#[derive(Copy)]\n#[derive(Clone)]\nstruct A;',
				expected: '#[derive(Clone)]\n#[derive(Copy)]\nstruct A;'
			},
			{
				content: '#[derive(Debug)]\n#[derive(Copy, Clone)]\nstruct A;',
				expected: '#[derive(Debug)]\n#[derive(Clone, Copy)]\nstruct A;'
			},
			{
				content: '#[derive(Copy)]\n#[derive(Debug, Clone)]\nstruct A;',
				expected: '#[derive(Clone)]\n#[derive(Debug, Copy)]\nstruct A;'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});

	test('Should handle duplicate derives without introducing extra duplicates', async () => {
		await setPreferredOrder('Clone, Copy');

		const cases = [
			{
				content: '#[derive(Clone, Copy, Clone)]\nstruct A;',
				expected: '#[derive(Clone, Copy, Clone)]\nstruct A;'
			},
			{
				content: '#[derive(Copy, Clone, Copy)]\nstruct A;',
				expected: '#[derive(Clone, Copy, Copy)]\nstruct A;'
			},
		];

		for (const testCase of cases) {
			const doc = await openRustDocument(testCase.content);
			const diagnostics = await waitForDiagnostics(doc, 1);
			assert.strictEqual(diagnostics.length, 1, testCase.content);

			const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
				'vscode.executeCodeActionProvider',
				doc.uri,
				diagnostics[0].range,
				vscode.CodeActionKind.QuickFix.value
			);

			const reorderAction = actions?.find((action) => action.title === 'Reorder derives');
			assert.ok(reorderAction?.edit, 'Expected reorder quick fix');
			await vscode.workspace.applyEdit(reorderAction!.edit!);
			assert.strictEqual(doc.getText(), testCase.expected, testCase.content);
		}
	});
});
