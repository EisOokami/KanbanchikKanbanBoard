import { CircleAlert } from "lucide-react";

interface ZodErrorsProps {
    error: string[] | undefined;
}

export function ZodErrors({ error }: Readonly<ZodErrorsProps>) {
    if (!error) {
        return null;
    }

    return error.map((error: string, index: number) => (
        <div
            key={index}
            role="alert"
            className="flex gap-1 py-1 text-sm text-red-500"
        >
            <div>
                <CircleAlert
                    className="mt-0.5 size-4 shrink-0"
                    aria-hidden="true"
                />
            </div>
            <p>{error}</p>
        </div>
    ));
}
