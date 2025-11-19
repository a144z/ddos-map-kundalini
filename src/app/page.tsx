import { DDoSWorldMap } from "@/components/ddos-world-map"

export default function Home() {
  return (
    <div className="min-h-screen bg-black">
      <main className="container mx-auto px-4 py-8">
        <DDoSWorldMap width={1400} height={700} />
      </main>
    </div>
  )
}
