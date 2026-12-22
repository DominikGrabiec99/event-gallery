import { BackLink } from "@/components/ui/back-link";
import { GuestPage } from "@/features/events/components/guest-page";
import { UploadScreen } from "@/features/upload/components/upload-screen";

export default async function GuestUploadPage({
  params,
}: PageProps<"/e/[eventRef]/upload">) {
  const { eventRef } = await params;
  return (
    <GuestPage>
      <div className="-ml-1 flex items-center gap-2">
        <BackLink href={`/e/${eventRef}`}>Wróć</BackLink>
      </div>
      <h1 className="-mt-3 font-display text-4xl">Wysyłanie</h1>
      <UploadScreen galleryPath={`/e/${eventRef}/gallery`} />
    </GuestPage>
  );
}
