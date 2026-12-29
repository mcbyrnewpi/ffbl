import './globals.css';
import SideNav from '@/components/layout/SideNav';
import AuthProvider from '@/components/auth/AuthProvider';
import { CommishModeBanner, CommishModeProvider } from '@/components/auth/CommishMode';
import { commishModeOn } from '@/server/commish-mode';
import { expireTradesAfterResponse } from '@/server/trades/expire-after';
import { GoogleAnalytics } from '@next/third-parties/google';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  expireTradesAfterResponse();
  const commishMode = await commishModeOn();
  return (
    <html lang="en">
      <body className="flex flex-col md:flex-row min-h-screen bg-slate-50 text-slate-900">
        
        {/* 🛡️ Wrap the app in our AuthProvider */}
        <AuthProvider>
          <CommishModeProvider initialOn={commishMode}>
            <SideNav />

            <main className="flex-1 w-full min-w-0">
              <CommishModeBanner />
              {children}
            </main>
          </CommishModeProvider>
        </AuthProvider>

        {/* GA4 Component pulling from .env file */}
        {process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID && (
          <GoogleAnalytics gaId={process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID} />
        )}

      </body>
    </html>
  );
}