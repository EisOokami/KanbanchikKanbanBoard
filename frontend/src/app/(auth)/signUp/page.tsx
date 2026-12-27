import SignUpForm from "@/components/ui/signUpForm/SignUpForm";

export default function SignUpPage() {
    return (
        <div className="flex min-h-screen w-full items-center justify-center px-4 py-8">
            <h1 className="sr-only">Create a Kanbanchik account</h1>
            <SignUpForm />
        </div>
    );
}
