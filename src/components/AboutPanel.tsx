import React from 'react';
import { Section } from './ui';

const A: React.FC<{ href: string; children: React.ReactNode }> = ({ href, children }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="font-medium text-primary-ink underline decoration-line-strong underline-offset-4 hover:decoration-current"
  >
    {children}
  </a>
);

export const AboutPanel: React.FC = () => (
  <div className="mx-auto max-w-3xl">
    <Section title="مصادر وِردي وتراخيصه">
      <dl className="card divide-y divide-line text-sm leading-relaxed">
        <div className="p-4">
          <dt className="font-semibold">النص القرآني ورسم مصحف المدينة</dt>
          <dd className="mt-1 text-ink-2">
            صفحات المصحف وخطوط مجمع الملك فهد عبر <A href="https://quran.com">Quran.com</A>، مع الحفاظ على النص العثماني
            كما هو.
          </dd>
        </div>
        <div className="p-4">
          <dt className="font-semibold">مرجع المطابقة</dt>
          <dd className="mt-1 text-ink-2">
            <A href="https://tanzil.net">Tanzil</A> (CC BY 3.0) و<A href="https://alquran.cloud">AlQuran Cloud</A> ومكتبة
            quran-meta (MIT).
          </dd>
        </div>
        <div className="p-4">
          <dt className="font-semibold">التلاوات</dt>
          <dd className="mt-1 text-ink-2">
            بث مباشر من <A href="https://quranicaudio.com">QuranicAudio</A> و<A href="https://mp3quran.net">MP3Quran</A> و
            <A href="https://everyayah.com">EveryAyah</A> دون إعادة استضافة.
          </dd>
        </div>
        <div className="p-4">
          <dt className="font-semibold">الخطوط</dt>
          <dd className="mt-1 text-ink-2">Readex Pro وReem Kufi وAmiri Quran، برخصة SIL Open Font.</dd>
        </div>
        <div className="p-4">
          <dt className="font-semibold">البرمجيات المفتوحة</dt>
          <dd className="mt-1 text-ink-2">
            React وVite وTailwind CSS وts-fsrs وquran-meta (MIT)، وDexie.js (Apache 2.0)، وLucide (ISC).
          </dd>
        </div>
      </dl>
    </Section>
  </div>
);
