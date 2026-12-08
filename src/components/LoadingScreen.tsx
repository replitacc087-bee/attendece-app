import React from 'react';
import defaultCrest from '../assets/images/institute_default_crest_1796714907105.jpg';

interface LoadingScreenProps {
  instituteName: string;
  logoUrl: string | null;
  error: string | null;
  onRetry: () => void;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  instituteName,
  logoUrl,
  error,
  onRetry,
}) => {
  const src = logoUrl || defaultCrest;

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-50 px-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-2xl border border-slate-200 bg-white p-3">
          <img
            src={src}
            alt={instituteName}
            referrerPolicy="no-referrer"
            className="h-full w-full object-contain animate-institute-pulse"
          />
        </div>
        <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
          {instituteName}
        </h1>
        {!error ? (
          <div className="mt-4 flex items-center gap-2.5 text-xs font-medium text-slate-500">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-emerald-600" />
            <span>Loading attendance workspace</span>
          </div>
        ) : (
          <div className="mt-5 w-full rounded-xl border border-red-200 bg-red-50 p-4 text-center">
            <p className="text-sm font-medium text-red-800">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors"
            >
              Retry Connection
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
