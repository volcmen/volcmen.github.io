import { Quake3About } from '@/components/games/quake3/about';
import { Quake3Game } from '@/components/games/quake3/quake3-game';

export default function Quake3Page() {
  return (
    <main className="container mx-auto flex min-h-screen flex-col items-center px-4 py-24">
      <h1 className="mb-8 bg-gradient-to-r from-primary to-primary/50 bg-clip-text text-center text-4xl font-bold text-transparent">
        Quake III
      </h1>
      <Quake3Game />
      <Quake3About />
    </main>
  );
}
