<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\BookResource;
use App\Models\Book;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

class BookController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:200'],
            'category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'page' => ['sometimes', 'integer', 'min:1'],
            'per_page' => ['sometimes', 'integer'],
        ]);
        $perPage = min(max((int) ($filters['per_page'] ?? 10), 1), 100);

        $books = Book::with('category')
            ->when($filters['search'] ?? null, function (Builder $query, string $search): void {
                $query->where(function (Builder $query) use ($search): void {
                    $query->where('title', 'like', '%'.$search.'%')
                        ->orWhere('author', 'like', '%'.$search.'%');
                });
            })
            ->when($filters['category_id'] ?? null, function (Builder $query, int $categoryId): void {
                $query->where('category_id', $categoryId);
            })
            ->latest()
            ->paginate($perPage)
            ->withQueryString();

        return BookResource::collection($books);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'category_id' => 'required|exists:categories,id',
            'title' => 'required|string|max:200',
            'author' => 'required|string|max:100',
            'price' => 'required|integer|min:0',
            'stock' => 'required|integer|min:0',
            'description' => 'nullable|string',
            'isbn' => 'nullable|string|max:50|unique:books,isbn',
        ]);

        $book = Book::create($data);

        return (new BookResource($book->load('category')))
            ->response()
            ->setStatusCode(201);
    }

    public function show(Book $book): BookResource
    {
        return new BookResource($book->load('category'));
    }

    public function update(Request $request, Book $book): BookResource
    {
        $data = $request->validate([
            'category_id' => 'sometimes|required|exists:categories,id',
            'title' => 'sometimes|required|string|max:200',
            'author' => 'sometimes|required|string|max:100',
            'price' => 'sometimes|required|integer|min:0',
            'stock' => 'sometimes|required|integer|min:0',
            'description' => 'nullable|string',
            'isbn' => 'nullable|string|max:50|unique:books,isbn,'.$book->id,
        ]);

        $book->update($data);

        return new BookResource($book->load('category'));
    }

    public function destroy(Book $book): Response
    {
        if ($book->orders()->exists()) {
            return response()->json(['message' => 'Buku sudah pernah dipesan'], 409);
        }

        $book->delete();

        if ($book->cover) {
            Storage::disk('public')->delete($book->cover);
        }

        return response()->noContent();
    }

    public function uploadCover(Request $request, Book $book): BookResource
    {
        $request->validate([
            'cover' => ['required', 'image', 'max:2048'],
        ]);

        $coverPath = $request->file('cover')->store('covers', 'public');

        if (! $coverPath) {
            abort(500, 'Sampul gagal disimpan.');
        }

        $previousCover = $book->cover;
        $book->update(['cover' => $coverPath]);

        if ($previousCover) {
            Storage::disk('public')->delete($previousCover);
        }

        return new BookResource($book->load('category'));
    }
}
