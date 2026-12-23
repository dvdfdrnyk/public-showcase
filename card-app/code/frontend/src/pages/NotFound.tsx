import { useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex h-svh items-center justify-center bg-background px-6 overflow-hidden">
      <div className="text-center">
        <h1 className="font-serif text-5xl font-normal tracking-[0.96px] text-foreground mb-4">
          404
        </h1>
        <p className="font-serif text-lg text-foreground/70 mb-8">
          Nothing here.
        </p>
        <a href="/" className="standard-button-primary">
          Return home
        </a>
      </div>
    </div>
  );
};

export default NotFound;
