import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { expect, userEvent, within } from "storybook/test";

import { NativeCheckbox } from "./native-checkbox";

const meta = {
  title: "Primitives/NativeCheckbox",
  component: NativeCheckbox,
  parameters: { layout: "padded" },
  args: { label: "I am 18 or older" },
} satisfies Meta<typeof NativeCheckbox>;

export default meta;
type Story = StoryObj<typeof meta>;

export const States: Story = {
  render: () => (
    <div className="flex max-w-md flex-col gap-1">
      <NativeCheckbox label="I am 18 or older" />
      <NativeCheckbox label="I agree to the service terms" defaultChecked />
      <NativeCheckbox label="Needs to be ticked" invalid />
      <NativeCheckbox label="Disabled" disabled />
      <NativeCheckbox label="Disabled and checked" disabled defaultChecked />
    </div>
  ),
};

export const LabelIsTheTarget: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText("I am 18 or older"));
    await expect(canvas.getByRole("checkbox")).toBeChecked();
  },
};

export const SpaceToggles: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.tab();
    await userEvent.keyboard(" ");
    await expect(canvas.getByRole("checkbox")).toBeChecked();
  },
};
