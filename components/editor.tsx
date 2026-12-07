'use client';

import { useEffect, useRef } from 'react';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { cpp } from '@codemirror/lang-cpp';
import { bracketMatching, HighlightStyle, indentOnInput, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState } from '@codemirror/state';
import { drawSelection, EditorView, highlightActiveLine, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { tags } from '@lezer/highlight';

const syntax = HighlightStyle.define([
  { tag: [tags.keyword, tags.controlKeyword, tags.operatorKeyword], color: '#82aaff' },
  { tag: [tags.string, tags.special(tags.string)], color: '#91d8b2' },
  { tag: [tags.number, tags.bool, tags.atom], color: '#ffbc88' },
  { tag: tags.comment, color: '#8398b4', fontStyle: 'italic' },
  { tag: [tags.typeName, tags.className, tags.definitionKeyword], color: '#82cbed' },
  { tag: [tags.function(tags.variableName), tags.function(tags.definition(tags.variableName))], color: '#d2dbfa' },
  { tag: [tags.processingInstruction, tags.meta], color: '#bba7ff' },
]);

export function Editor({ code, onChange, label = 'C source editor', readOnly = false, compact = false }: {
  code: string; onChange?: (value: string) => void; label?: string; readOnly?: boolean; compact?: boolean;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const instance = useRef<EditorView | null>(null);
  const changing = useRef(false);
  const access = useRef(new Compartment());
  const callback = useRef(onChange);
  useEffect(() => { callback.current = onChange; }, [onChange]);

  const initial = useRef({ code, label, readOnly });
  useEffect(() => {
    if (!mount.current) return;
    const first = initial.current;
    const view = new EditorView({
      parent: mount.current,
      state: EditorState.create({
        doc: first.code,
        extensions: [
          cpp(), lineNumbers(), drawSelection(), history(), bracketMatching(), indentOnInput(), syntaxHighlighting(syntax),
          EditorState.tabSize.of(4), keymap.of([...defaultKeymap, ...historyKeymap]),
          highlightActiveLine(), placeholder('Write C source…'), EditorView.lineWrapping,
          EditorView.theme({}, { dark: true }),
          access.current.of([
            EditorState.readOnly.of(first.readOnly), EditorView.editable.of(!first.readOnly),
            first.readOnly ? [] : keymap.of([indentWithTab]),
            EditorView.contentAttributes.of({ 'aria-label': first.label, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' }),
          ]),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !changing.current) callback.current?.(update.state.doc.toString());
          }),
        ],
      }),
    });
    instance.current = view;
    return () => { view.destroy(); instance.current = null; };
  }, []);

  useEffect(() => {
    const view = instance.current;
    if (!view || view.state.doc.toString() === code) return;
    changing.current = true;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
    changing.current = false;
  }, [code]);

  useEffect(() => {
    instance.current?.dispatch({ effects: access.current.reconfigure([
      EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
      readOnly ? [] : keymap.of([indentWithTab]),
      EditorView.contentAttributes.of({ 'aria-label': label, autocapitalize: 'off', autocomplete: 'off', spellcheck: 'false' }),
    ]) });
  }, [readOnly, label]);

  return <div className={'code-editor' + (compact ? ' compact-editor' : '')} ref={mount} />;
}
