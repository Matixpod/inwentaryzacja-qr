/** Tytuł strony z opcjonalnym opisem (DESIGN.md: nagłówek stron bez pogrubienia). */
export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-6">
      <h1 className="font-heading text-[26px] leading-8 tracking-[-0.02em] md:text-[32px] md:leading-[38px]">
        {title}
      </h1>
      {description && <p className="mt-1 text-[15px] text-steel">{description}</p>}
    </div>
  );
}
