export interface NicheGenre {
  id: string;
  name: string;
  subtitle: string;
  region: string;
  query: string;
  accentColor: string;
  imageUrl?: string;
}

export interface Track {
  id: string;
  name: string;
  artists: string;
  artistList: string[];
  album: string;
  albumImage: string | null;
  durationMs: number;
  previewUrl: string | null;
  spotifyUrl: string;
  uri: string;
  popularity: number;
  releaseYear: string;
  genreLabel?: string;
  source?: 'spotify' | 'catalog';
}

export interface ArtistItem {
  id: string;
  name: string;
  genres: string[];
  image: string | null;
  followers: number;
  spotifyUrl: string;
}

export interface PlaylistItem {
  id: string;
  name: string;
  description: string;
  image: string | null;
  trackCount: number;
  spotifyUrl: string;
}

export interface AuthStatus {
  connected: boolean;
  profile: {
    id: string;
    displayName: string;
    product?: string;
    avatar?: string;
  } | null;
  spotifyConfigured: boolean;
  spotifyPremiumRequired?: boolean;
  elevenLabsConfigured: boolean;
  cloudflareAIConfigured: boolean;
  youtubeApiConfigured?: boolean;
  flipkartConfigured?: boolean;
  redirectUri?: string;
}

export interface ElevenLabsVoice {
  id: string;
  name: string;
  category: string;
  accent: string;
  description: string;
}

export interface LocalLanguage {
  code: string;
  label: string;
  nativeLabel: string;
  samplePrompt: string;
}

export const SUPPORTED_LANGUAGES: LocalLanguage[] = [
  {
    code: 'en-US',
    label: 'English',
    nativeLabel: 'English',
    samplePrompt: 'Play calm Japanese City Pop tracks',
  },
  {
    code: 'hi-IN',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    samplePrompt: 'कोई शांत सूफ़ी या क़व्वाली गाना चलाओ',
  },
  {
    code: 'mr-IN',
    label: 'Marathi',
    nativeLabel: 'मराठी',
    samplePrompt: 'मराठी इंडी किंवा शांत लोकगीते दाखव',
  },
  {
    code: 'ta-IN',
    label: 'Tamil',
    nativeLabel: 'தமிழ்',
    samplePrompt: 'கர்நாடக ஃப்யூஷன் பாடல்கள் இயக்கு',
  },
  {
    code: 'te-IN',
    label: 'Telugu',
    nativeLabel: 'తెలుగు',
    samplePrompt: 'శాంతమైన ఇండీ ఫోక్ పాటలు ప్లే చేయి',
  },
  {
    code: 'bn-IN',
    label: 'Bengali',
    nativeLabel: 'বাংলা',
    samplePrompt: 'শান্ত অ্যাকোস্টিক ফোক গান চালাও',
  },
  {
    code: 'es-ES',
    label: 'Spanish',
    nativeLabel: 'Español',
    samplePrompt: 'Reproduce bossa nova y guitarra acústica',
  },
  {
    code: 'fr-FR',
    label: 'French',
    nativeLabel: 'Français',
    samplePrompt: 'Joue des morceaux ambient noir calmes',
  },
  {
    code: 'ja-JP',
    label: 'Japanese',
    nativeLabel: '日本語',
    samplePrompt: '夜のシティポップを流して',
  },
  {
    code: 'ko-KR',
    label: 'Korean',
    nativeLabel: '한국어',
    samplePrompt: '잔잔한 한국 인디 노래 틀어줘',
  },
  {
    code: 'pt-BR',
    label: 'Portuguese',
    nativeLabel: 'Português',
    samplePrompt: 'Toca clássicos de bossa nova',
  },
  {
    code: 'ar-SA',
    label: 'Arabic',
    nativeLabel: 'العربية',
    samplePrompt: 'شغل موسيقى بلوز الصحراء الهادئة',
  },
  {
    code: 'de-DE',
    label: 'German',
    nativeLabel: 'Deutsch',
    samplePrompt: 'Spiele ruhigen Dub Techno',
  },
];

export const AUTO_LANGUAGE: LocalLanguage = {
  code: 'auto',
  label: 'Auto-detect (Any Language)',
  nativeLabel: 'Auto',
  samplePrompt: 'Play Lata Mangeshkar old classic Marathi songs live concert full video',
};

export interface YouTubeVideo {
  id: string;
  title: string;
  channel: string;
  channelUrl: string;
  duration: string;
  views: string;
  publishedTime: string;
  description: string;
  thumbnail: string;
  url: string;
  embedUrl: string;
  matchScore: number;
}

export interface InterpreterTurn {
  id: string;
  timestamp: string;
  languageName: string;
  transcript: string;
  action: string;
  query?: string;
  categoryId?: string;
  responseText: string;
  englishTranslation: string;
  voiceEngine: 'elevenlabs' | 'browser' | 'text';
}

export interface ShoppingProduct {
  id: string; title: string; description: string; brand: string; imageUrl: string | null;
  price: number | null; mrp: number | null; currency: string; discountPercent: number | null;
  inStock: boolean; categoryPath: string; affiliateUrl: string; sourceQuery: string;
}
export interface ShoppingSubSection {
  id: string; title: string; description: string; products: ShoppingProduct[]; error?: string;
}
export interface ShoppingCategory {
  id: 'fashion' | 'electronics' | 'tvs'; title: string; subtitle: string;
  sections: ShoppingSubSection[]; totalProducts: number;
}
export interface ShoppingCatalogResponse {
  configured: boolean; fetchedAt: string; affiliateAttached: boolean;
  categories: ShoppingCategory[]; warnings?: string[]; error?: string; code?: string;
}
export type AppView = 'discover' | 'devotional' | 'concerts' | 'youtube' | 'genres' | 'popular' | 'library' | 'shopping' | 'interpreter';

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const totalSeconds = Math.floor(ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
