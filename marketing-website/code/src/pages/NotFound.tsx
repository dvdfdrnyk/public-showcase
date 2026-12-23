import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <div className="pt-20">
      <section className="py-24 md:py-32 min-h-[60vh] flex items-center justify-center">
        <div className="max-w-2xl mx-auto px-8 text-center">
          <h1 className="font-display text-6xl md:text-8xl text-foreground mb-6">
            404
          </h1>
          <h2 className="font-display text-2xl md:text-3xl text-foreground mb-4">
            Page Not Found
          </h2>
          <p className="font-body text-lg text-muted-foreground mb-10 max-w-md mx-auto">
            The page you are looking for might have been removed, had its name
            changed, or is temporarily unavailable.
          </p>
          <Link to="/" className="btn-primary">
            <span>Return Home</span>
          </Link>
        </div>
      </section>
    </div>
  );
};

export default NotFound;
