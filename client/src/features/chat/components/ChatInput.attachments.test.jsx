import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import ChatInput from "./ChatInput";

test("allows sending a file without text after upload is ready", () => {
  const onSendMessage = vi.fn(() => true);
  render(
    <ChatInput
      canSend
      draftKey="9"
      draftsRef={{ current: {} }}
      isSending={false}
      onSendMessage={onSendMessage}
      attachments={[
        {
          localId: "one",
          file: { name: "report.pdf" },
          status: "ready",
          progress: 100,
          attachmentId: "attachment-1",
        },
      ]}
      onChooseFiles={vi.fn()}
      onRemoveFile={vi.fn()}
      onRetryFile={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));
  expect(onSendMessage).toHaveBeenCalledWith("");
  expect(screen.getByText("report.pdf")).toBeInTheDocument();
});
