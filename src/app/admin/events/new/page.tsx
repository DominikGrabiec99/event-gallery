import type { Metadata } from "next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EventForm } from "@/features/events/components/event-form";
import { requireAdmin } from "@/features/admin/auth";
import { getAppOrigin } from "@/lib/http/origin";

export const metadata: Metadata = { title: "Nowe wydarzenie" };

export default async function NewEventPage() {
  await requireAdmin();
  const origin = await getAppOrigin();
  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <CardTitle>
          <h1 className="text-xl font-semibold">Nowe wydarzenie</h1>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <EventForm origin={origin} />
      </CardContent>
    </Card>
  );
}
