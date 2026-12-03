import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import ChatInput from "./ChatInput";

test("keeps draft keystrokes inside the composer", () => {
  const parentRender = jest.fn();
  const draftsRef = { current: {} };
  const onSendMessage = jest.fn(() => true);

  function Harness() {
    parentRender();
    return (
      <ChatInput
        canSend
        draftKey="9"
        draftsRef={draftsRef}
        draftRestore={null}
        isSending={false}
        onSendMessage={onSendMessage}
      />
    );
  }

  render(<Harness />);
  const textarea = screen.getByLabelText("Tin nhắn mới");

  fireEvent.change(textarea, { target: { value: "Bản nháp" } });

  expect(textarea).toHaveValue("Bản nháp");
  expect(draftsRef.current["9"]).toBe("Bản nháp");
  expect(parentRender).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Gửi tin nhắn" }));

  expect(onSendMessage).toHaveBeenCalledWith("Bản nháp");
  expect(textarea).toHaveValue("");
  expect(draftsRef.current["9"]).toBe("");
  expect(parentRender).toHaveBeenCalledTimes(1);
});
