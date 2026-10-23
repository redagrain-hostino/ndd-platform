/**
 * Utility to convert timestamps into human-readable relative time (e.g. "2h ago", "Yesterday", "3d ago")
 */
export function timeAgo(dateString: string): string {
  if (!dateString) return '';

  try {
    // Normalizing string e.g. "2026-09-15 14:10" -> "2026-09-15T14:10:00"
    const formatted = dateString.includes('T') ? dateString : dateString.replace(' ', 'T');
    const date = new Date(formatted);
    
    if (isNaN(date.getTime())) {
      return dateString;
    }

    // Relative to mock current simulation time
    const now = new Date('2026-09-16T13:22:00');
    const diffMs = now.getTime() - date.getTime();

    // If date is in the future
    if (diffMs < 0) {
      return 'Just now';
    }

    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffSecs < 60) {
      return 'Just now';
    }
    if (diffMins < 60) {
      return `${diffMins} min ago`;
    }
    if (diffHours < 24) {
      return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
    }
    if (diffDays === 1) {
      return 'Yesterday';
    }
    if (diffDays < 7) {
      return `${diffDays} days ago`;
    }
    if (diffDays < 30) {
      const weeks = Math.floor(diffDays / 7);
      return `${weeks} week${weeks > 1 ? 's' : ''} ago`;
    }
    const months = Math.floor(diffDays / 30);
    return `${months} month${months > 1 ? 's' : ''} ago`;
  } catch {
    return dateString;
  }
}
