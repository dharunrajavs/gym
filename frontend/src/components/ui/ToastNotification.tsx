import { Toaster } from 'sonner';

export function ToastNotification() {
  return (
    <Toaster
      theme="dark"
      position="top-right"
      richColors
      closeButton
      toastOptions={{
        style: {
          fontFamily: 'Inter, system-ui, sans-serif',
        },
      }}
    />
  );
}
