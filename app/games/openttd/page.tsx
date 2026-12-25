import { OpenTtdGame } from '@/components/games/openttd/openttd-game';

export default function OpenTtdPage() {
  return (
    <main className="container mx-auto flex min-h-screen flex-col items-center px-4 py-24">
      <h1 className="mb-8 bg-gradient-to-r from-primary to-primary/50 bg-clip-text text-center text-4xl font-bold text-transparent">
        OpenTTD 16.0
      </h1>
      <OpenTtdGame />
    </main>
  );
}
