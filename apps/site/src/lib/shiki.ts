import 'server-only';

import { createHighlighter, type ThemeRegistration } from 'shiki';

const credDark: ThemeRegistration = {
  name: 'cred-dark',
  type: 'dark',
  colors: {
    'editor.background': '#00000000',
    'editor.foreground': '#FAFAF9'
  },
  tokenColors: [
    {
      scope: ['comment', 'comment.block', 'comment.line'],
      settings: { foreground: '#8A837D', fontStyle: '' }
    },
    {
      scope: ['keyword', 'keyword.control', 'storage', 'storage.type', 'storage.modifier'],
      settings: { foreground: '#F0A5B3' }
    },
    {
      scope: [
        'entity.name.function',
        'support.function',
        'meta.function-call',
        'variable.function'
      ],
      settings: { foreground: '#C2CB6E' }
    },
    {
      scope: ['string', 'string.quoted', 'string.template', 'string.regexp'],
      settings: { foreground: '#A5C8FF' }
    },
    {
      scope: ['constant.numeric', 'constant.language', 'constant.character', 'support.constant'],
      settings: { foreground: '#F5B97A' }
    },
    {
      scope: ['meta.object-literal.key', 'support.type.property-name'],
      settings: { foreground: '#D6D3D1' }
    },
    {
      scope: ['entity.name.type', 'entity.name.class', 'support.type', 'support.class'],
      settings: { foreground: '#E7D3A8' }
    },
    {
      scope: ['punctuation', 'keyword.operator'],
      settings: { foreground: '#A6A09B' }
    },
    {
      scope: ['support.variable.property', 'meta.property-name', 'variable.other.property'],
      settings: { foreground: '#A5C8FF' }
    }
  ]
};

const highlighterPromise = createHighlighter({
  themes: [credDark],
  langs: ['ts', 'bash']
});

export type HighlightLanguage = 'ts' | 'bash';

export async function highlight(code: string, lang: HighlightLanguage = 'ts'): Promise<string> {
  const highlighter = await highlighterPromise;

  return highlighter.codeToHtml(code, {
    lang,
    theme: 'cred-dark'
  });
}
