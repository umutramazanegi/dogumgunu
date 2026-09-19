import React, { useState } from 'react';
import { X, Server, Copy, Check, Terminal, ExternalLink, ShieldCheck } from 'lucide-react';

interface DokployGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const DokployGuideModal: React.FC<DokployGuideModalProps> = ({ isOpen, onClose }) => {
  const [copiedSection, setCopiedSection] = useState<string | null>(null);

  if (!isOpen) return null;

  const copyToClipboard = (text: string, section: string) => {
    navigator.clipboard.writeText(text);
    setCopiedSection(section);
    setTimeout(() => setCopiedSection(null), 2000);
  };

  const dockerfileContent = `FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/firebase-applet-config.json ./firebase-applet-config.json
RUN npm install -g tsx

EXPOSE 3000
CMD ["tsx", "server.ts"]`;

  const dockerComposeContent = `version: '3.8'
services:
  birthday-notifier:
    build: .
    restart: always
    ports:
      - "3000:3000"
    environment:
      - NODE_ENV=production
      - TELEGRAM_BOT_TOKEN=YOUR_TELEGRAM_BOT_TOKEN
      - TELEGRAM_DEFAULT_CHAT_ID=YOUR_CHAT_ID
      - PORT=3000`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-900 to-indigo-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/50 border border-indigo-400/30 flex items-center justify-center text-white">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold">Dokploy ile Kendi Sunucunuza Deploy Etme</h3>
              <p className="text-xs text-slate-300">
                Sunucunuzda 7/24 kesintisiz çalışması için adım adım Dokploy kurulum rehberi
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-xl transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto text-xs text-slate-700">
          {/* Adım 1 */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs">
                1
              </span>
              Dokploy Panelinde Yeni Application Oluşturma
            </div>
            <p className="text-slate-600 pl-8">
              Dokploy panelinize giriş yapın, bir Proje seçip <strong>"Create Application"</strong> butonuna tıklayın. Uygulama adı olarak <code>birthday-notifier</code> belirleyin.
            </p>
          </div>

          {/* Adım 2: Dockerfile */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs">
                  2
                </span>
                Dockerfile (Build Type: Dockerfile)
              </div>
              <button
                onClick={() => copyToClipboard(dockerfileContent, 'dockerfile')}
                className="flex items-center gap-1 text-blue-600 hover:text-blue-700 font-semibold text-xs"
              >
                {copiedSection === 'dockerfile' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSection === 'dockerfile' ? 'Kopyalandı!' : 'Dockerfile Kopyala'}
              </button>
            </div>
            <div className="relative pl-8">
              <pre className="bg-slate-900 text-slate-100 p-3 rounded-xl overflow-x-auto font-mono text-[11px] leading-relaxed">
                {dockerfileContent}
              </pre>
            </div>
          </div>

          {/* Adım 3: Dokploy Environment Variables */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs">
                3
              </span>
              Dokploy Ortam Değişkenleri (Environment Variables)
            </div>
            <div className="pl-8 space-y-1">
              <p className="text-slate-600">Dokploy uygulamanızın <strong>Environment</strong> sekmesine şunları ekleyin:</p>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 font-mono text-[11px] space-y-1 text-slate-800">
                <div>NODE_ENV=production</div>
                <div>PORT=3000</div>
                <div>TELEGRAM_BOT_TOKEN=7xxxxxxxx:AAExxxxxxxxxx</div>
                <div>TELEGRAM_DEFAULT_CHAT_ID=123456789</div>
              </div>
            </div>
          </div>

          {/* Adım 4: Port & Domain */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs">
                4
              </span>
              Port ve Domain Yapılandırması
            </div>
            <p className="text-slate-600 pl-8">
              Dokploy uygulamanızın Container Port değerini <strong>3000</strong> olarak ayarlayın. İsterseniz Traefik üzerinden kendi domain veya subdomain'inizi (örn: <code>dogumgunu.siteadiniz.com</code>) bağlayabilir ve otomatik SSL sertifikası alabilirsiniz.
            </p>
          </div>

          {/* 7/24 Cron Açıklaması */}
          <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-emerald-900">
              <div className="font-semibold mb-0.5">7/24 Otomatik Bildirim Sistemi</div>
              <div className="text-[11px] text-emerald-800">
                Sunucunuzda uygulama container olarak çalıştığı sürece arkaplandaki zamanlayıcı (node-cron), her gün saat <strong>00:00'da</strong> doğum günü olan kişilere tebrik mesajı; sabah saat <strong>09:00'da</strong> ise yaklaşan doğum günlerinin hatırlatmasını Telegram'ınıza otomatik olarak gönderecektir.
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 flex items-center justify-end bg-slate-50">
          <button
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-xl transition-colors"
          >
            Anladım, Kapat
          </button>
        </div>
      </div>
    </div>
  );
};
