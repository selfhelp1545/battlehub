import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { ShieldCheck } from 'lucide-react';

export default function ResetPassword() {
  const navigate = useNavigate();

  useEffect(() => {
    const timer = setTimeout(() => {
      navigate('/auth/login', { replace: true });
    }, 1500);
    return () => clearTimeout(timer);
  }, [navigate]);

  return (
    <div className="flex items-center justify-center min-h-[70vh] p-4">
      <Card className="w-full max-w-md bg-gray-900 border-gray-800 text-white shadow-2xl">
        <CardHeader className="space-y-2 text-center">
          <div className="mx-auto bg-orange-500/15 p-3 rounded-full w-14 h-14 flex items-center justify-center mb-2">
            <ShieldCheck className="w-8 h-8 text-orange-500" />
          </div>
          <CardTitle className="text-xl font-bold tracking-tight">Use 6-Digit OTP Password Reset</CardTitle>
          <CardDescription className="text-gray-400">
            Password reset links are disabled. Please tap &ldquo;Forgot Password?&rdquo; on the Login screen to reset via 6-digit OTP code.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button className="w-full bg-[#F35F03] hover:brightness-105 text-white font-bold" onClick={() => navigate('/auth/login', { replace: true })}>
            Go to Login
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
