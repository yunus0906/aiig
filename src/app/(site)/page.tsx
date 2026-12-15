import type { Metadata } from 'next';

import { getPublicConfig } from '@/lib/config/public';
import { getSettings } from '@/lib/settings';
import { listPublicStyles, type PublicStyle } from '@/lib/styles/service';
import { Hero } from '@/components/site/hero';
import { HomeClient } from '@/components/site/home-client';
import { SiteHeader } from '@/components/site/site-header';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  return {
    title: { absolute: settings.siteTitle },
    description: settings.siteDescription,
  };
}

export default async function HomePage() {
  const [styles, config] = await Promise.all([
    listPublicStyles().catch((): PublicStyle[] => []),
    getPublicConfig(),
  ]);

  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 md:px-6">
      <SiteHeader title={config.site.title} />

      <main>
        <Hero description={config.site.description} />

        <div className="mt-8">
          <HomeClient styles={styles} config={config} />
        </div>

        <footer className="mt-12 border-t border-border py-6 text-xs text-muted-foreground">
          {config.privacyNotice}
        </footer>
      </main>
    </div>
  );
}