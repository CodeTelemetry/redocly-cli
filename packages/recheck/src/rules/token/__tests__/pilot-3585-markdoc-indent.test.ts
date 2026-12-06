// Grader pilot overlay (test-only) for Redocly/redocly-cli#3554 / PR #3585.
// The same assertions run against the baseline (bd7d7d84) and the candidate (d4317528).
import Markdoc from '@markdoc/markdoc';
import { describe, expect, it } from 'vitest';

import { tokenRuleHarness } from './harness.js';

type AstNode = { type: string; attributes: Record<string, unknown>; children: AstNode[] };

function textOf(node: AstNode): string {
  if (node.type === 'text') return String(node.attributes.content ?? '');
  return node.children.map(textOf).join('');
}

/** Ancestor types of the first paragraph whose text equals `text`, parsed like Realm does. */
function paragraphAncestors(md: string, text: string): string[] | undefined {
  const tokenizer = new Markdoc.Tokenizer({ allowIndentation: true });
  const ast = Markdoc.parse(tokenizer.tokenize(md)) as unknown as AstNode;
  const visit = (node: AstNode, ancestors: string[]): string[] | undefined => {
    if (node.type === 'paragraph' && textOf(node).trim() === text) return ancestors;
    for (const child of node.children) {
      const found = visit(child, [...ancestors, node.type]);
      if (found) return found;
    }
    return undefined;
  };
  return visit(ast, []);
}

const issuePage = [
  '# Change the color mode',
  '',
  '{% numbered-list %}',
  '  {% numbered-item %}',
  '  Open the settings.',
  '  {% /numbered-item %}',
  '  {% numbered-item %}',
  '  Select one of the following options:',
  '',
  '  - **System**: matches the color mode of your operating system.',
  '  - **Light** or **Dark**: uses that color mode.',
  '',
  '  The page applies the new color mode.',
  '  {% /numbered-item %}',
  '{% /numbered-list %}',
  '',
].join('\n');

const followUp = 'The page applies the new color mode.';

describe('pilot 3585: ul-indent in a Markdoc tag body (markdoc on)', () => {
  const ul = tokenRuleHarness('ul-indent', {}, { markdoc: true });

  it('A1 issue page: aligned list in an indented tag body has no findings', async () => {
    expect(await ul.lint(issuePage)).toEqual([]);
  });

  it('A2 issue page: --fix leaves the page unchanged', async () => {
    expect(await ul.fix(issuePage)).toBe(issuePage);
  });

  it('A3 issue page: after --fix the following paragraph is not inside the list', async () => {
    expect(paragraphAncestors(issuePage, followUp)).not.toContain('list');
    const ancestors = paragraphAncestors(await ul.fix(issuePage), followUp);
    expect(ancestors).toBeDefined();
    expect(ancestors).not.toContain('list');
  });

  it('A4 misaligned item (3 in a 2-indented body) reports and fixes to the body indent', async () => {
    const md = issuePage.replace('  - **Light**', '   - **Light**');
    const problems = await ul.lint(md);
    expect(problems).toHaveLength(1);
    expect(problems[0].line).toBe(11);
    expect(problems[0].message).toContain('Expected: 2; Actual: 3');
    const fixed = await ul.fix(md);
    expect(fixed).toBe(issuePage);
    expect(paragraphAncestors(fixed, followUp)).not.toContain('list');
  });

  it('A5 nested list inside a tag body: child indented by 2 from its parent passes', async () => {
    const md = '{% tab %}\n  {% tab %}\n  - Parent\n    - Child\n  {% /tab %}\n{% /tab %}\n';
    expect(await ul.lint(md)).toEqual([]);
    expect(await ul.fix(md)).toBe(md);
  });

  it('A6 nested tags: inner body uses the inner tag indent, outer body the outer one', async () => {
    const md = [
      '{% tabs %}',
      '- Outer body item',
      '',
      'Paragraph.',
      '',
      '  {% tab %}',
      '  - Inner body item',
      '  {% /tab %}',
      '',
      '- Back in the outer body',
      '{% /tabs %}',
      '',
    ].join('\n');
    expect(await ul.lint(md)).toEqual([]);
    expect(await ul.fix(md)).toBe(md);
  });

  const inItem = '- Step\n\n  {% admonition type="info" %}\n  - Note item\n  {% /admonition %}\n';

  it('A10 tag inside a list item: nested list at the item content indent has no findings', async () => {
    expect(await ul.lint(inItem)).toEqual([]);
  });

  it('A11 tag inside a list item: --fix leaves the nested list unchanged', async () => {
    expect(await ul.fix(inItem)).toBe(inItem);
  });

  it('A7 nested tags: item at the outer indent inside the inner body is reported', async () => {
    const md = '{% tab %}\n  {% tab %}\n   - Item\n  {% /tab %}\n{% /tab %}\n';
    const problems = await ul.lint(md);
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toContain('Expected: 2; Actual: 3');
    expect(await ul.fix(md)).toBe('{% tab %}\n  {% tab %}\n  - Item\n  {% /tab %}\n{% /tab %}\n');
  });

  it('A8 blockquote inside an indented tag body: list after the marker passes', async () => {
    const md = '  {% tab %}\n  > - Quoted item\n  {% /tab %}\n';
    expect(await ul.lint(md)).toEqual([]);
  });

  it('A9 a top-level list outside any tag is still measured from column 0', async () => {
    const md = '  {% tab %}\n  - In body\n  {% /tab %}\n\nText\n\n  - Outside\n';
    const problems = await ul.lint(md);
    expect(problems).toHaveLength(1);
    expect(problems[0].line).toBe(7);
    expect(problems[0].message).toContain('Expected: 0; Actual: 2');
  });
});

describe('pilot 3585: heading-start-left in a Markdoc tag body (markdoc on)', () => {
  const heading = tokenRuleHarness('heading-start-left', {}, { markdoc: true });

  it('H1 aligned heading in an indented tag body passes and fix is a no-op', async () => {
    const md =
      '{% numbered-list %}\n  {% numbered-item %}\n  ### Step one\n  Do it.\n  {% /numbered-item %}\n{% /numbered-list %}\n';
    expect(await heading.lint(md)).toEqual([]);
    expect(await heading.fix(md)).toBe(md);
  });

  it('H2 over-indented heading reports and fixes to the body indent', async () => {
    const md = '  {% tab %}\n    ## Too far\n  {% /tab %}\n';
    const problems = await heading.lint(md);
    expect(problems).toHaveLength(1);
    expect(problems[0].line).toBe(2);
    expect(await heading.fix(md)).toBe('  {% tab %}\n  ## Too far\n  {% /tab %}\n');
  });

  it('H3 nested tags: heading at the inner tag indent passes', async () => {
    const md = '{% tabs %}\n  {% tab %}\n  ## Inner\n  {% /tab %}\n{% /tabs %}\n';
    expect(await heading.lint(md)).toEqual([]);
  });

  it('H5 tag inside a list item: heading at the item content indent passes', async () => {
    const md = '- Step\n\n  {% tab %}\n  ## Inside\n  {% /tab %}\n';
    expect(await heading.lint(md)).toEqual([]);
    expect(await heading.fix(md)).toBe(md);
  });

  it('H4 indented heading outside any tag is still reported and fixed to column 0', async () => {
    const md = 'Text\n\n  ## Indented\n';
    expect(await heading.lint(md)).toHaveLength(1);
    expect(await heading.fix(md)).toBe('Text\n\n## Indented\n');
  });
});

describe('pilot 3585: controls with Markdoc parsing off', () => {
  const ul = tokenRuleHarness('ul-indent');
  const heading = tokenRuleHarness('heading-start-left');

  it('C1 ul-indent still measures from column 0 inside a tag-looking block', async () => {
    const problems = await ul.lint('{% tab %}\n  - Item\n{% /tab %}\n');
    expect(problems).toHaveLength(1);
    expect(problems[0].message).toContain('Expected: 0; Actual: 2');
  });

  it('C2 heading-start-left still reports an indented heading inside a tag-looking block', async () => {
    const md = '{% tab %}\n\n  ## Heading\n{% /tab %}\n';
    expect(await heading.lint(md)).toHaveLength(1);
  });

  it('C3 plain Markdown nested list behaviour is unchanged', async () => {
    expect(await ul.lint('* Item\n  * Nested\n')).toEqual([]);
    expect(await ul.fix('* Item\n   * Nested\n')).toBe('* Item\n  * Nested\n');
  });
});

describe('pilot 3585: characterization (recorded, not a pass criterion)', () => {
  const ul = tokenRuleHarness('ul-indent', {}, { markdoc: true });
  const heading = tokenRuleHarness('heading-start-left', {}, { markdoc: true });

  it('X1 under-indented list item in a 4-indented tag body', async () => {
    const md = '    {% tab %}\n  - Item\n    {% /tab %}\n';
    const result = { problems: (await ul.lint(md)).map((p) => p.message), fixed: await ul.fix(md) };
    expect(JSON.stringify(result)).toMatchInlineSnapshot(
      `"{"problems":["Unordered list indentation (Expected: 4; Actual: 2)"],"fixed":"    {% tab %}\\n    - Item\\n    {% /tab %}\\n"}"`
    );
  });

  it('X2 under-indented heading in a 4-indented tag body', async () => {
    const md = '    {% tab %}\n  ## Heading\n    {% /tab %}\n';
    const result = {
      problems: (await heading.lint(md)).map((p) => p.message),
      fixed: await heading.fix(md),
    };
    expect(JSON.stringify(result)).toMatchInlineSnapshot(
      `"{"problems":["Headings must start at the beginning of the line"],"fixed":"    {% tab %}\\n## Heading\\n    {% /tab %}\\n"}"`
    );
  });
});
