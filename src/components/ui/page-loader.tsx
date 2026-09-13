/**
 * PageLoader Component
 * 
 * Displays animated logo during page navigation and data loading.
 * Uses the Logo.png image with CSS animations.
 */

interface PageLoaderProps {
  fullScreen?: boolean;
}

export function PageLoader({ fullScreen = true }: PageLoaderProps) {
  if (fullScreen) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
        {/* Animated Logo with spinning ring */}
        <div className="relative flex items-center justify-center">
          <img
            src="/Logo.png"
            alt="PrematchPredicts"
            className="h-32 w-32 object-contain sm:h-40 sm:w-40 animate-pulse"
            style={{
              animation: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite'
            }}
          />
          {/* Spinning ring around logo */}
          <div 
            className="absolute inset-0 rounded-full border-4 border-[#10B981] border-t-transparent"
            style={{
              animation: 'spin 1s linear infinite'
            }}
          />
        </div>
      </div>
    );
  }

  // Inline loader (for use within page content areas - shows below header)
  return (
    <div className="flex items-center justify-center py-32">
      <div className="relative flex items-center justify-center">
        <img
          src="/Logo.png"
          alt="PrematchPredicts"
          className="h-24 w-24 object-contain sm:h-32 sm:w-32 animate-pulse"
          style={{
            animation: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite'
          }}
        />
        {/* Spinning ring around logo */}
        <div 
          className="absolute inset-0 rounded-full border-4 border-[#10B981] border-t-transparent"
          style={{
            animation: 'spin 1s linear infinite'
          }}
        />
      </div>
    </div>
  );
}
