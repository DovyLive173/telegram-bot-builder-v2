import { Placeholder, Button } from "@telegram-apps/telegram-ui";

export function ErrorScreen({ error }: { error: unknown }) {
  return (
    <Placeholder
      header="Something went wrong"
      description={error instanceof Error ? error.message : String(error)}
      action={<Button onClick={() => location.reload()}>Reload</Button>}
    />
  );
}
