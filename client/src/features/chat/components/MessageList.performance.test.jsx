import React, { Profiler, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import MessageList from "./MessageList";

jest.mock("../../../shared/ui/Dialog", () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock("framer-motion", () => {
  const React = require("react");
  return {
    motion: {
      div: React.forwardRef(({ initial, animate, transition, ...props }, ref) =>
        React.createElement("div", { ...props, ref }),
      ),
    },
    useReducedMotion: () => true,
  };
});

const messages = Array.from({ length: 300 }, (_, index) => ({
  MessageId: index + 1,
  senderId: 7,
  message: `Lịch sử cuộc trò chuyện ${index + 1}`,
  Timestamp: "2026-01-30T12:00:00.000Z",
  readReceipts: [],
}));

const messageGroups = [
  {
    key: "2026-01-30",
    label: "Hôm nay",
    messages,
  },
];

const messageListProps = {
  currentUserId: 7,
  hasMessages: true,
  isDirectConversationPending: false,
  isDirectConversationSuccess: true,
  isFetchingPreviousPage: false,
  isFetchPreviousPageError: false,
  isMessagesPending: false,
  loadOlderMessages: jest.fn(),
  messageGroups,
  messageListRef: React.createRef(),
  onScroll: jest.fn(),
  selectedUserName: "member",
  latestSeenMessageId: null,
};

test("keeps history rendering isolated from draft-only state updates", () => {
  const onRender = jest.fn();

  function Harness() {
    const [draft, setDraft] = useState("");

    return (
      <>
        <input
          aria-label="Bản nháp"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <Profiler id="message-list" onRender={onRender}>
          <MessageList {...messageListProps} />
        </Profiler>
      </>
    );
  }

  render(<Harness />);
  const initialCommits = onRender.mock.calls.length;
  expect(initialCommits).toBeGreaterThan(0);

  fireEvent.change(screen.getByRole("textbox", { name: "Bản nháp" }), {
    target: { value: "M" },
  });

  const [, , actualDuration, baseDuration] =
    onRender.mock.calls[onRender.mock.calls.length - 1];
  expect(actualDuration).toBeLessThan(baseDuration * 0.1);
});
