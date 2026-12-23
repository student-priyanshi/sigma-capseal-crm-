import Brand from "./Brand";

export default function AuthScreen({ children }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <section className="card w-full max-w-md p-8">
        <Brand />
        <div className="mt-6">{children}</div>
      </section>
    </main>
  );
}
