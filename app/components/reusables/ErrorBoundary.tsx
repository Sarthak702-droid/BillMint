"use client";

import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";

type ErrorBoundaryProps = {
    children: React.ReactNode;
    title?: string;
    description?: string;
};

type ErrorBoundaryState = {
    hasError: boolean;
};

export class ErrorBoundary extends React.Component<
    ErrorBoundaryProps,
    ErrorBoundaryState
> {
    constructor(props: ErrorBoundaryProps) {
        super(props);
        this.state = { hasError: false };
    }

    static getDerivedStateFromError(): ErrorBoundaryState {
        return { hasError: true };
    }

    componentDidCatch(error: Error): void {
        console.error("[billmint:ui] ErrorBoundary caught:", error);
    }

    handleReset = () => {
        this.setState({ hasError: false });
    };

    render() {
        if (this.state.hasError) {
            return (
                <div className="mx-auto my-10 max-w-lg rounded-2xl border border-rose-200 bg-rose-50/80 p-6 text-center dark:border-rose-900/60 dark:bg-rose-950/40">
                    <AlertTriangle className="mx-auto h-8 w-8 text-rose-600 dark:text-rose-400" />
                    <h2 className="mt-3 text-lg font-semibold text-foreground">
                        {this.props.title ?? "Something hit a snag"}
                    </h2>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                        {this.props.description ??
                            "Your invoice data is completely safe. Reload this panel to continue."}
                    </p>
                    <div className="mt-4 flex justify-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={this.handleReset}
                        >
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                            Retry Panel
                        </Button>
                        <Button
                            type="button"
                            variant="brand"
                            size="sm"
                            onClick={() => window.location.reload()}
                        >
                            Reload Page
                        </Button>
                    </div>
                </div>
            );
        }

        return this.props.children;
    }
}

export default ErrorBoundary;
