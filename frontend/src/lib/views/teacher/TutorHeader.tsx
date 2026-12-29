import { ChevronRight, Download, Languages, PanelLeft, SquarePen } from 'lucide-react';
import { teacherText as t } from '../../i18n/teacher';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function TutorHeader({ session }: { session: TutorSession }) {
  useSignals();
  const { storageError, thread, sample, title, select, changeLanguage, toggleMenu, exportThread } = session;

  return (
    <>
      {' '}
      <header className="desk-top">
        <button aria-label={t.value.menu} onClick={toggleMenu} className="icon open-menu">
          <PanelLeft />
        </button>
        <button onClick={() => select()} title={t.value.newChat} className="teacher-name">
          {t.value.teacher}
        </button>
        <ChevronRight className="divider" />
        <span className="topic">{title.value}</span>
        {sample.value && !thread.value ? <small className="example-tag">{t.value.example}</small> : null}
        <div className="top-actions">
          {thread.value ? (
            <button
              title={t.value.exportChat}
              aria-label={t.value.exportChat}
              onClick={exportThread}
              className="icon"
            >
              <Download />
            </button>
          ) : null}
          <button
            title={t.value.newChat}
            aria-label={t.value.newChat}
            onClick={() => select()}
            className="icon"
          >
            <SquarePen />
          </button>
          <button
            aria-label={t.value.language}
            title={t.value.language}
            onClick={changeLanguage}
            className="icon"
          >
            <Languages />
          </button>
        </div>
      </header>
      {storageError.value ? (
        <p role="alert" className="warning">
          {t.value.storageError}
        </p>
      ) : null}
    </>
  );
}
