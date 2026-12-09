export function WazzupFrame({ url, className }: { url: string; className: string }) {
  return (
    <iframe className={className} src={url} title="Wazzup" referrerPolicy="no-referrer"
      allow="microphone; clipboard-write" />
  );
}
