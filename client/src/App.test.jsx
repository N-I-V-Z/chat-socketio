import React, { act } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { configureStore } from "@reduxjs/toolkit";
import { Provider } from "react-redux";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import api, { refreshAccessToken } from "./shared/api/client";
import rootReducer from "./features/auth/store/reduces/rootReducer";
import { ToastProvider } from "./shared/ui/ToastProvider";
import App from "./App";

vi.mock("./shared/api/client", () => ({
  __esModule: true,
  default: {
    post: vi.fn(),
  },
  clearAccessToken: vi.fn(),
  refreshAccessToken: vi.fn(),
}));

vi.mock("./features/auth/Login", () => {
  return {
    __esModule: true,
    default: () => React.createElement("p", null, "Login screen"),
  };
});

vi.mock("./features/auth/Register", () => {
  return {
    __esModule: true,
    default: () => React.createElement("p", null, "Register screen"),
  };
});

vi.mock("./features/chat/Chat", () => {
  return {
    __esModule: true,
    default: () => React.createElement("p", null, "Chat screen"),
  };
});

vi.mock("./features/settings/SettingsPage", () => {
  return {
    __esModule: true,
    default: () => React.createElement("p", null, "Settings screen"),
  };
});

vi.mock("./features/admin/AdminDashboard", () => {
  return {
    __esModule: true,
    default: () => React.createElement("p", null, "Admin screen"),
  };
});

vi.mock("./shared/ui/Dialog", () => {
  return {
    __esModule: true,
    default: () => React.createElement(React.Fragment),
  };
});

async function renderApp(path) {
  window.history.pushState({}, "", path);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const store = configureStore({ reducer: rootReducer });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>
        <ToastProvider>
          <App />
        </ToastProvider>
      </Provider>
    </QueryClientProvider>,
  );

  await act(async () => {
    await Promise.resolve();
  });

  return {
    queryClient,
    ...view,
  };
}

beforeEach(() => {
  api.post.mockReset();
  refreshAccessToken.mockReset();
  window.history.pushState({}, "", "/");
});

afterEach(() => {
  cleanup();
});

test("redirects a signed-in non-admin away from the admin route", async () => {
  refreshAccessToken.mockResolvedValue({
    user: { userId: 9, userName: "member", role: "user" },
  });

  await renderApp("/admin");

  expect(await screen.findByText("Chat screen")).toBeInTheDocument();
  expect(screen.queryAllByRole("link", { name: "Quản trị" })).toHaveLength(0);
});

test("allows an admin to open the admin route inside the shared shell", async () => {
  refreshAccessToken.mockResolvedValue({
    user: { userId: 7, userName: "nivz", role: "admin" },
  });

  await renderApp("/admin");

  expect(await screen.findByText("Admin screen")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Quản trị" })).toHaveLength(2);
});

test("opens settings inside the authenticated shell", async () => {
  refreshAccessToken.mockResolvedValue({
    user: { userId: 9, userName: "member", role: "user" },
  });
  await renderApp("/settings");
  expect(await screen.findByText("Settings screen")).toBeInTheDocument();
  expect(screen.getAllByRole("link", { name: "Cài đặt" })).toHaveLength(2);
});

test("redirects unauthenticated visitors to login from the admin route", async () => {
  refreshAccessToken.mockRejectedValue({ response: { status: 401 } });

  await renderApp("/admin");

  expect(await screen.findByText("Login screen")).toBeInTheDocument();
});
