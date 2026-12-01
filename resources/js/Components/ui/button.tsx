import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "@radix-ui/react-slot";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
    "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-[var(--opacity-disabled)] select-none cursor-pointer active:scale-[0.98] active:transition-transform",
    {
        variants: {
            variant: {
                primary:
                    "border border-transparent bg-primary text-white hover:bg-primary-hover hover:border-primary-hover active:bg-primary-active",
                primaryOnDark:
                    "border border-white bg-white text-navy hover:border-light-gray hover:bg-light-gray active:bg-white",
                navy:
                    "bg-primary text-white border border-transparent hover:bg-primary-hover hover:border-primary-hover active:bg-primary-active",
                secondary:
                    "border border-border-soft bg-transparent text-navy hover:bg-electric-light hover:border-border-strong",
                outline:
                    "border border-border-soft bg-transparent text-navy hover:bg-electric-light hover:border-border-strong",
                outlineLight:
                    "border border-white/30 bg-white/5 text-white hover:border-white/60 hover:bg-white/10 focus-visible:ring-focus-ring-on-dark",
                ghost:
                    "bg-transparent text-body-text hover:bg-electric-light hover:text-primary",
                link:
                    "text-primary underline-offset-4 hover:text-primary-hover hover:underline p-0 h-auto font-medium",
            },
            size: {
                default: "h-11 px-5 py-2 min-w-[88px] touch-target",
                sm: "h-10 rounded-md px-4 text-xs min-w-[72px] touch-target",
                lg: "h-12 rounded-lg px-7 text-base min-w-[104px] touch-target",
                icon: "h-11 w-11 p-0 touch-target",
                iconSm: "h-10 w-10 p-0 rounded-md touch-target",
            },
        },
        defaultVariants: {
            variant: "primary",
            size: "default",
        },
    }
);

export interface ButtonProps
    extends React.ButtonHTMLAttributes<HTMLButtonElement>,
        VariantProps<typeof buttonVariants> {
    asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
    ({ className, variant, size, asChild = false, ...props }, ref) => {
        const Comp = asChild ? Slot : "button";
        return (
            <Comp
                className={cn(buttonVariants({ variant, size, className }))}
                ref={ref}
                {...props}
            />
        );
    }
);
Button.displayName = "Button";

export { Button, buttonVariants };