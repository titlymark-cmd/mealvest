import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { AmbassadorLoadError } from "./AmbassadorLoadError";

describe("AmbassadorLoadError", () => {
  it("shows the load failure and retries when requested", () => {
    const onRetry = jest.fn();
    render(<AmbassadorLoadError message="Service unavailable" onRetry={onRetry} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("disables retry while a request is in progress", () => {
    render(<AmbassadorLoadError message="Service unavailable" onRetry={jest.fn()} loading />);

    expect(screen.getByRole("button", { name: "Retrying..." })).toBeDisabled();
  });
});
